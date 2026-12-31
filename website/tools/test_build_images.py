"""Test of build_images.py. Skipped without Pillow, which the other tools do not need."""

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
try:
    from PIL import Image

    import build_images
except ImportError:
    Image = None


@unittest.skipUnless(Image, "Pillow is not installed")
class BuildImages(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.docs = Path(folder.name) / "docs"
        self.out = Path(folder.name) / "site/screens"
        (self.docs / "screenshots").mkdir(parents=True)

    def draw(self, name: str, width: int, height: int) -> None:
        Image.new("RGB", (width, height), "teal").save(self.docs / name)

    def test_writes_two_widths_and_the_picture_itself(self):
        self.draw("screenshots/list.png", 2560, 1600)
        self.draw("screenshots/phone-list.png", 780, 1688)
        self.draw("workflow.png", 1840, 954)
        self.draw("social-preview.png", 1280, 640)
        self.assertEqual(build_images.main(["", str(self.docs), str(self.out)]), 0)
        sizes = {}
        for file in self.out.iterdir():
            with Image.open(file) as picture:
                sizes[file.name] = picture.size
        self.assertEqual(
            sizes,
            {
                "list.png": (2560, 1600),
                "list-900.webp": (900, 562),
                "list-1800.webp": (1800, 1125),
                "phone-list.png": (780, 1688),
                "phone-list-390.webp": (390, 844),
                "phone-list-780.webp": (780, 1688),
                "workflow.png": (1840, 954),
                "workflow-920.webp": (920, 477),
                "workflow-1840.webp": (1840, 954),
            },
        )

    def test_refuses_a_picture_that_would_have_to_grow(self):
        self.draw("screenshots/small.png", 1000, 600)
        with self.assertRaisesRegex(SystemExit, "narrower"):
            build_images.main(["", str(self.docs), str(self.out)])

    def test_fails_without_pictures(self):
        self.assertEqual(build_images.main(["", str(self.docs), str(self.out)]), 1)


if __name__ == "__main__":
    unittest.main()
