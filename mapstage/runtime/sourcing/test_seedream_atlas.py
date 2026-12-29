"""Offline tests. No network, reference uploads or billing."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch

from PIL import Image
import seedream_atlas as atlas


class AtlasTest(TestCase):
    def test_limits(self):
        self.assertEqual(atlas.check_pixels('1536x1536')[2], 2359296)
        for size in ('0x4', '2000x2000'):
            with self.assertRaises(ValueError):
                atlas.check_pixels(size)
        with TemporaryDirectory() as d, patch.object(atlas.urllib.request, "urlopen") as request:
            root = Path(d)
            book = root / 'budget.json'
            atlas.save_budget(book, {'spent_cny': .95, 'calls': []})
            for cap, error in [(1, RuntimeError), (1.2, ValueError), (float('nan'), ValueError)]:
                with self.assertRaises(error):
                    atlas.call_seedream('test', '1536x1536', root / 'atlas.png', book, cap)
            request.assert_not_called()

    def test_review_is_separate(self):
        with TemporaryDirectory() as d, patch.object(atlas, 'call_seedream') as generate:
            args = ['atlas', '--out-dir', d, '--name', 'test', '--slice-names', 'item']
            with patch('sys.argv', args + ['--prompt', 'test']), patch('sys.stderr'), self.assertRaises(SystemExit):
                atlas.main()
            path = Path(d) / 'test_sheet.png'
            Image.new('RGB', (90, 90)).save(path)
            with patch('sys.argv', args + ['--reviewed-sheet']), patch.object(atlas, 'soft_matte_cell',
                    side_effect=lambda cell, mode: cell.convert('RGBA')):
                atlas.main()
            self.assertTrue((Path(d) / 'sprites/item.png').is_file())
            generate.assert_not_called()


if __name__ == '__main__':
    main()
