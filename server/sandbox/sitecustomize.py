# Loaded by Python in a box, before the program.
import os
import sys

if os.name == 'nt':
    # Since 3.12.4, a folder made "for me only" (as tempfile and pip do) shuts out the box itself, which is not the user
    # for Windows. The folder of the box is already closed to everybody else.
    _mkdir = os.mkdir

    def mkdir(path, mode=0o777, *, dir_fd=None):
        return _mkdir(path, 0o777 if mode == 0o700 else mode, dir_fd=dir_fd)

    os.mkdir = mkdir

# The fonts fpdf starts with know neither the euro sign nor most alphabets: a PDF stopped on its first "€".
# The free ones shipped with matplotlib are used in their place, one style at a time.
_FONTS = {
    'helvetica': ('DejaVuSans', 'Oblique'),
    'arial': ('DejaVuSans', 'Oblique'),
    'times': ('DejaVuSerif', 'Italic'),
    'courier': ('DejaVuSansMono', 'Oblique'),
}


def _with_every_sign(module):
    from importlib.util import find_spec

    found = find_spec('matplotlib')
    if not found or not found.origin:
        return
    folder = os.path.join(os.path.dirname(found.origin), 'mpl-data', 'fonts', 'ttf')
    real = module.FPDF.set_font

    def set_font(self, family=None, style='', size=0):
        name, slanted = _FONTS.get(str(family or '').lower(), ('', ''))
        letters = str(getattr(style, 'style', style) or '').upper()
        bold, italic = 'B' in letters, 'I' in letters
        end = ('Bold' if bold else '') + (slanted if italic else '')
        file = os.path.join(folder, name + ('-' + end if end else '') + '.ttf')
        if name and os.path.isfile(file):
            key = ('B' if bold else '') + ('I' if italic else '')
            if name.lower() + key not in self.fonts:
                self.add_font(name, key, file)
            family = name
        return real(self, family, style, size)

    module.FPDF.set_font = set_font


class _Watch:
    """Waits for fpdf, and costs nothing to the programs that do not use it."""

    @staticmethod
    def find_spec(name, path=None, target=None):
        if name != 'fpdf.fpdf':
            return None
        from importlib.machinery import PathFinder

        spec = PathFinder.find_spec(name, path)
        if spec and spec.loader:
            load = spec.loader.exec_module

            def exec_module(module):
                load(module)
                try:
                    _with_every_sign(module)
                except Exception:
                    pass  # fpdf as it is

            spec.loader.exec_module = exec_module
        return spec


sys.meta_path.insert(0, _Watch)
