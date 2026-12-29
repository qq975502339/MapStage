#!/usr/bin/env python3
"""
MapStage Seedream 5.5 Sprite-Atlas Generator & Soft-Matte Slicer.

Hard guardrails (enforced before every HTTP request):
  1. Pixel cap: width * height <= 2,610,000 (261万像素). Default 1536x1536 (2,359,296 px).
  2. Per-video budget cap: tracked in <out_dir>/seedream_budget.json; rejects any call
     that would exceed --max-budget-cny (default 1.00 RMB per video).
  3. Zero secrets in code: reads ARK_API_KEY from env or repo-root .env.local (gitignored).
"""
import argparse
import base64
import json
import os
import sys
import time
import urllib.request
import urllib.error
from pathlib import Path
from PIL import Image
import numpy as np

MAX_PIXELS = 2_610_000
PRICE_OUT_CNY = 0.13   # <= 261万像素 output image
PRICE_REF_CNY = 0.05   # optional reference image input


def load_env_local(repo_root: Path):
    env_file = repo_root / ".env.local"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())


def check_pixels(size_str: str):
    parts = size_str.lower().split("x")
    if len(parts) != 2 or not parts[0].isdigit() or not parts[1].isdigit():
        raise ValueError(f"size must be explicit WxH (e.g. 1536x1536), got {size_str!r}")
    w, h = int(parts[0]), int(parts[1])
    px = w * h
    if min(w, h) < 1:
        raise ValueError("Image dimensions must be positive")
    if px > MAX_PIXELS:
        raise ValueError(f"BLOCKED: {w}x{h} = {px:,} px exceeds strict limit {MAX_PIXELS:,} px!")
    return w, h, px


def load_budget(budget_path: Path):
    if budget_path.exists():
        return json.loads(budget_path.read_text(encoding="utf-8"))
    return {"spent_cny": 0.0, "calls": []}


def save_budget(budget_path: Path, data: dict):
    budget_path.parent.mkdir(parents=True, exist_ok=True)
    budget_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


def img_to_data_uri(path: Path) -> str:
    ext = path.suffix.lower().lstrip(".")
    mime = "image/jpeg" if ext in ("jpg", "jpeg") else f"image/{ext or 'png'}"
    b64 = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{b64}"


def call_seedream(prompt: str, size: str, out_path: Path, budget_path: Path,
                  max_budget_cny: float = 1.00, ref_image: Path = None, model: str = None):
    w, h, px = check_pixels(size)
    if not 0 <= max_budget_cny <= 1.0:
        raise ValueError("Budget must be within 0–1 CNY")
    est_cost = PRICE_OUT_CNY + (PRICE_REF_CNY if ref_image else 0.0)
    budget = load_budget(budget_path)
    if budget["spent_cny"] + est_cost > max_budget_cny + 1e-6:
        raise RuntimeError(
            f"BUDGET BLOCKED: spent={budget['spent_cny']:.2f} + est={est_cost:.2f} "
            f"> max {max_budget_cny:.2f} CNY ({budget_path})"
        )

    api_key = os.environ.get("ARK_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("ARK_API_KEY not found in environment or .env.local")
    base_url = os.environ.get("ARK_BASE_URL", "https://ark.cn-beijing.volces.com/api/v3").rstrip("/")
    model_id = model or os.environ.get("ARK_MODEL", "doubao-seedream-5-5-261028")

    payload = {
        "model": model_id,
        "prompt": prompt,
        "size": f"{w}x{h}",
        "response_format": "b64_json",
        "watermark": False,
    }
    if ref_image:
        payload["image"] = img_to_data_uri(ref_image)

    req = urllib.request.Request(
        f"{base_url}/images/generations",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    print(f"[seedream] POST {model_id} size={w}x{h} ({px:,} px <= {MAX_PIXELS:,}), est={est_cost:.2f} CNY ...")
    try:
        with urllib.request.urlopen(req, timeout=180) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_txt = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Ark HTTP {e.code}: {err_txt}") from e

    item = body["data"][0]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if "b64_json" in item and item["b64_json"]:
        raw = base64.b64decode(item["b64_json"])
        out_path.write_bytes(raw)
    elif "url" in item and item["url"]:
        with urllib.request.urlopen(item["url"], timeout=120) as r2:
            out_path.write_bytes(r2.read())
    else:
        raise RuntimeError(f"Unexpected Ark response keys: {list(item.keys())}")

    im = Image.open(out_path)
    actual_px = im.width * im.height
    print(f"[seedream] Saved {out_path} ({im.width}x{im.height} = {actual_px:,} px)")

    budget["spent_cny"] = round(budget["spent_cny"] + est_cost, 4)
    budget["calls"].append({
        "ts": time.strftime("%Y-%m-%d %H:%M:%S"),
        "model": model_id,
        "file": str(out_path.name),
        "req_size": f"{w}x{h}",
        "actual_size": f"{im.width}x{im.height}",
        "actual_px": actual_px,
        "has_ref": bool(ref_image),
        "est_cny": est_cost,
    })
    save_budget(budget_path, budget)
    check_pixels(f"{im.width}x{im.height}")
    print(f"[seedream] Budget used: {budget['spent_cny']:.2f} / {max_budget_cny:.2f} CNY")
    return out_path


def soft_matte_cell(cell_im: Image.Image, mode: str = "parchment") -> Image.Image:
    """
    Remove uniform background from a grid cell WITHOUT leaving white/beige sticker halos
    or trapped background holes (e.g., between two palm trunks or under crane booms).
    - mode='parchment': computes local smooth background plane + removes both exterior AND
      enclosed parchment holes while preserving soft watercolor shadows & foothill washes.
    - mode='clean': crisp subject extraction for ships/locks/icons on ocean or map.
    """
    from collections import deque
    from scipy.ndimage import distance_transform_edt, label, gaussian_filter

    arr = np.array(cell_im.convert("RGB"), dtype=np.float32)
    h, w, _ = arr.shape
    pad = max(6, min(h, w) // 24)
    border = np.concatenate([
        arr[:pad, :, :].reshape(-1, 3),
        arr[-pad:, :, :].reshape(-1, 3),
        arr[:, :pad, :].reshape(-1, 3),
        arr[:, -pad:, :].reshape(-1, 3),
    ], axis=0)
    bg = np.median(border, axis=0)

    # Smooth the image slightly (sigma=0.8) just for distance test so tiny paper grain specks don't trigger
    smooth_arr = np.stack([gaussian_filter(arr[:, :, c], sigma=0.8) for c in range(3)], axis=-1)
    diff = smooth_arr - bg[None, None, :]
    dist = np.sqrt(0.30 * diff[:, :, 0] ** 2 + 0.59 * diff[:, :, 1] ** 2 + 0.11 * diff[:, :, 2] ** 2)

    bg_thresh = 18.0 if mode == "parchment" else 20.0
    is_bg_cand = dist < bg_thresh
    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_bg_cand[0, x]:
            visited[0, x] = True; q.append((0, x))
        if is_bg_cand[h - 1, x]:
            visited[h - 1, x] = True; q.append((h - 1, x))
    for y in range(h):
        if is_bg_cand[y, 0]:
            visited[y, 0] = True; q.append((y, 0))
        if is_bg_cand[y, w - 1]:
            visited[y, w - 1] = True; q.append((y, w - 1))
    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg_cand[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    if mode == "parchment":
        # Also punch out enclosed pure parchment holes (like gaps between twin palm trunks & fronds!)
        # A pixel matching bg very closely (dist < 14.5) and bright (luma > bg_luma - 14) is parchment paper, not foliage!
        bg_luma = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]
        luma = 0.299 * smooth_arr[:, :, 0] + 0.587 * smooth_arr[:, :, 1] + 0.114 * smooth_arr[:, :, 2]
        inner_holes = (dist < 14.5) & (luma > bg_luma - 14.0)
        bg_mask = visited | inner_holes

        # Remove tiny isolated foreground dust specks (< 60 px)
        fg_labels, n_fg = label(~bg_mask)
        if n_fg > 0:
            counts = np.bincount(fg_labels.ravel())
            counts[0] = 0
            tiny = counts < 60
            bg_mask |= tiny[fg_labels]

        # Smooth watercolor alpha ramp: preserves soft foothill fades & warm ground shadows!
        lo, hi = 11.0, 36.0
        soft_a = np.clip((dist - lo) / (hi - lo), 0.0, 1.0)
        d_in = distance_transform_edt(~bg_mask)
        # Keep genuine dark/saturated interiors solid while softly feathering watercolor edges
        interior_boost = np.clip((d_in - 3.5) / 9.0, 0.0, 1.0) * np.clip((dist - 10.0) / 14.0, 0.0, 1.0)
        alpha = np.where(bg_mask, 0.0, np.maximum(soft_a, interior_boost))
        alpha = gaussian_filter(alpha, sigma=0.6)
        alpha = np.where(bg_mask & (alpha < 0.08), 0.0, alpha)

        # Unmix background color on semi-transparent edges so shadows blend seamlessly on MapLibre ground
        rgb = arr.copy()
        edge_mask = (alpha > 0.02) & (alpha < 0.94)
        a_safe = np.maximum(alpha, 0.22)
        unmixed = np.clip((arr - bg[None, None, :] * (1.0 - a_safe[:, :, None])) / a_safe[:, :, None], 0, 255)
        rgb[edge_mask] = 0.68 * unmixed[edge_mask] + 0.32 * arr[edge_mask]
    elif mode == "ship":
        # Ocean ships sit on dark blue water: remove BOTH warm parchment bg AND pale grey painted paper shadow
        # connected to exterior (low saturation + bright/mid-bright), keeping rich dark navy/red/ochre ship hull crisp!
        max_c = np.max(smooth_arr, axis=-1)
        min_c = np.min(smooth_arr, axis=-1)
        sat = max_c - min_c
        luma = 0.299 * smooth_arr[:, :, 0] + 0.587 * smooth_arr[:, :, 1] + 0.114 * smooth_arr[:, :, 2]
        # Pale grey paper shadow has low saturation (<22) and mid-grey luma (125..224);
        # luma >= 225 protects crisp bright-white ship superstructures/bridges!
        is_shadow_or_bg = (dist < 22.0) | ((sat < 22.0) & (luma > 125.0) & (luma < 224.0) & (dist < 110.0))
        vis2 = np.zeros((h, w), dtype=bool)
        q2 = deque()
        for x in range(w):
            if is_shadow_or_bg[0, x]: vis2[0, x] = True; q2.append((0, x))
            if is_shadow_or_bg[h - 1, x]: vis2[h - 1, x] = True; q2.append((h - 1, x))
        for y in range(h):
            if is_shadow_or_bg[y, 0]: vis2[y, 0] = True; q2.append((y, 0))
            if is_shadow_or_bg[y, w - 1]: vis2[y, w - 1] = True; q2.append((y, w - 1))
        while q2:
            cy, cx = q2.popleft()
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if 0 <= ny < h and 0 <= nx < w and not vis2[ny, nx] and is_shadow_or_bg[ny, nx]:
                    vis2[ny, nx] = True
                    q2.append((ny, nx))
        bg_mask = vis2
        fg_labels, n_fg = label(~bg_mask)
        if n_fg > 0:
            counts = np.bincount(fg_labels.ravel()); counts[0] = 0
            bg_mask |= (counts < 80)[fg_labels]
        d_in = distance_transform_edt(~bg_mask)
        alpha = np.clip((d_in - 0.8) / 1.8, 0.0, 1.0)
        rgb = arr.copy()
        edge_mask = (alpha > 0.02) & (alpha < 0.95)
        a_safe = np.maximum(alpha, 0.30)
        unmixed = np.clip((arr - bg[None, None, :] * (1.0 - a_safe[:, :, None])) / a_safe[:, :, None], 0, 255)
        rgb[edge_mask] = 0.80 * unmixed[edge_mask] + 0.20 * arr[edge_mask]
    else:
        bg_mask = visited.copy()
        # Remove tiny dust islands
        fg_labels, n_fg = label(~bg_mask)
        if n_fg > 0:
            counts = np.bincount(fg_labels.ravel())
            counts[0] = 0
            bg_mask |= (counts < 50)[fg_labels]
        d_in = distance_transform_edt(~bg_mask)
        alpha = np.clip((d_in - 0.9) / 2.0, 0.0, 1.0)
        rgb = arr.copy()
        edge_mask = (alpha > 0.02) & (alpha < 0.95)
        a_safe = np.maximum(alpha, 0.28)
        unmixed = np.clip((arr - bg[None, None, :] * (1.0 - a_safe[:, :, None])) / a_safe[:, :, None], 0, 255)
        rgb[edge_mask] = 0.78 * unmixed[edge_mask] + 0.22 * arr[edge_mask]

    alpha[:4, :] = 0; alpha[-4:, :] = 0; alpha[:, :4] = 0; alpha[:, -4:] = 0

    rgba = np.dstack([np.clip(rgb, 0, 255).astype(np.uint8), np.clip(alpha * 255.0, 0, 255).astype(np.uint8)])
    out = Image.fromarray(rgba, mode="RGBA")
    bbox = out.getbbox()
    if bbox:
        x0 = max(0, bbox[0] - 6)
        y0 = max(0, bbox[1] - 6)
        x1 = min(w, bbox[2] + 6)
        y1 = min(h, bbox[3] + 6)
        out = out.crop((x0, y0, x1, y1))
    return out


def slice_grid(sheet_path: Path, out_dir: Path, names: list, rows: int = 3, cols: int = 3,
               modes: dict = None, inset_pct: float = 0.03):
    if rows < 1 or cols < 1 or not 0 < len(names) <= rows * cols:
        raise ValueError("Invalid grid dimensions or slice count")
    if len(set(names)) != len(names) or any(not n or Path(n).name != n for n in names):
        raise ValueError("Slice names must be unique file stems")
    with Image.open(sheet_path) as sheet:
        check_pixels(f"{sheet.width}x{sheet.height}")
        im = sheet.convert("RGB")
    W, H = im.size
    cw, ch = W / cols, H / rows
    out_dir.mkdir(parents=True, exist_ok=True)
    saved = []
    for idx, name in enumerate(names):
        if idx >= rows * cols:
            break
        r, c = divmod(idx, cols)
        x0 = int(round((c + inset_pct) * cw))
        y0 = int(round((r + inset_pct) * ch))
        x1 = int(round((c + 1 - inset_pct) * cw))
        y1 = int(round((r + 1 - inset_pct) * ch))
        cell = im.crop((x0, y0, x1, y1))
        mode = (modes or {}).get(name, "parchment")
        matted = soft_matte_cell(cell, mode=mode)
        fp = out_dir / f"{name}.png"
        matted.save(fp, format="PNG")
        saved.append(str(fp))
        print(f"[slice] {name}.png -> {matted.width}x{matted.height} (mode={mode})")
    return saved


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--name", required=True, help="sheet stem name")
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--prompt")
    mode.add_argument("--reviewed-sheet", action="store_true",
                      help="Slice the existing high-resolution sheet after visual review. No API call.")
    ap.add_argument("--size", default="1536x1536", help="WxH with W*H <= 2,610,000")
    ap.add_argument("--ref", default=None, help="optional style reference image path")
    ap.add_argument("--max-budget-cny", type=float, default=1.00)
    ap.add_argument("--slice-names", default=None, help="comma-separated names for grid")
    ap.add_argument("--rows", type=int, default=3)
    ap.add_argument("--cols", type=int, default=3)
    ap.add_argument("--clean-names", default="", help="comma-separated names using crisp mode")
    args = ap.parse_args()

    out_dir = Path(args.out_dir)
    sheet_path = out_dir / f"{args.name}_sheet.png"
    if args.reviewed_sheet != bool(args.slice_names):
        ap.error("Generate without --slice-names, inspect the full sheet, then use --reviewed-sheet --slice-names ...")
    if not args.reviewed_sheet:
        load_env_local(Path(__file__).resolve().parents[3])
        call_seedream(
            prompt=args.prompt, size=args.size, out_path=sheet_path,
            budget_path=out_dir / "seedream_budget.json",
            max_budget_cny=args.max_budget_cny,
            ref_image=Path(args.ref) if args.ref else None,
        )
    else:
        names = [s.strip() for s in args.slice_names.split(",") if s.strip()]
        clean_set = {s.strip() for s in args.clean_names.split(",") if s.strip()}
        modes = {n: ("clean" if n in clean_set else "parchment") for n in names}
        slice_grid(sheet_path, out_dir / "sprites", names, rows=args.rows, cols=args.cols, modes=modes)


if __name__ == "__main__":
    main()
