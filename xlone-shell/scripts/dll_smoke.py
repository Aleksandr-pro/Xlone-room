#!/usr/bin/env python3
"""Load the release DLL and invoke one registration export on Windows."""
import ctypes
import sys


def main():
    if len(sys.argv) != 3 or sys.argv[1] not in {"load", "register", "unregister"}:
        print("usage: dll_smoke.py load|register|unregister DLL", file=sys.stderr)
        return 2
    action, path = sys.argv[1], sys.argv[2]
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.LoadLibraryW.argtypes = [ctypes.c_wchar_p]
    kernel32.LoadLibraryW.restype = ctypes.c_void_p
    kernel32.GetProcAddress.argtypes = [ctypes.c_void_p, ctypes.c_char_p]
    kernel32.GetProcAddress.restype = ctypes.c_void_p
    kernel32.FreeLibrary.argtypes = [ctypes.c_void_p]
    kernel32.FreeLibrary.restype = ctypes.c_int

    module = kernel32.LoadLibraryW(path)
    if not module:
        print(f"LoadLibraryW failed: {ctypes.get_last_error()}")
        return 10
    export = {"load": "DllMain", "register": "DllRegisterServer", "unregister": "DllUnregisterServer"}[action]
    address = kernel32.GetProcAddress(module, export.encode("ascii"))
    if not address:
        print(f"GetProcAddress({export}) failed: {ctypes.get_last_error()}")
        kernel32.FreeLibrary(module)
        return 11
    if action == "load":
        print(f"Loaded {path}; found {export}")
        kernel32.FreeLibrary(module)
        return 0

    function = ctypes.CFUNCTYPE(ctypes.c_int32)(address)
    result = function()
    print(f"{export} returned 0x{result & 0xFFFFFFFF:08X}")
    kernel32.FreeLibrary(module)
    return 0 if result >= 0 else 1


if __name__ == "__main__":
    sys.exit(main())
