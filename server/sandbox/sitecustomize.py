# Loaded by Python in a Windows box. Since 3.12.4, a folder made "for me only" (as tempfile and pip do) shuts out the
# box itself, which is not the user for Windows. The folder of the box is already closed to everybody else.
import os

_mkdir = os.mkdir


def mkdir(path, mode=0o777, *, dir_fd=None):
    return _mkdir(path, 0o777 if mode == 0o700 else mode, dir_fd=dir_fd)


os.mkdir = mkdir
