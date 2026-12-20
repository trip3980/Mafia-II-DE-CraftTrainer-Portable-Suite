# Security & Transparency Policy

This trainer is built strictly for offline, single-player use in **Mafia II: Definitive Edition**.

## Safety Guarantees

1. **100% Auditable Source**: `mafia2_trainer.py` uses only Python 3's standard library (`ctypes`, `tkinter`, `struct`, `json`, `zipfile`, `threading`)—zero third-party binary wheels, zero obfuscated blobs, and zero network calls.
2. **Zero DLL Injection or Shellcode**: The trainer never injects DLLs or writes executable code into the game process. It reads and writes only 4-byte numeric values (`Int32` / `Float`) that you explicitly add to **Active Cheats**, or exports plain-text `scripts/trainer.lua`.
3. **Zero Guessed Memory Addresses**: Because game memory moves on every launch and chapter load, the trainer never writes to hardcoded static hex offsets.
4. **Loading-Screen Crash Guard**: Before every 50ms freeze update, the trainer verifies the address still holds a valid number. If a chapter reload moves game memory, the cheat automatically unfreezes instead of crashing your game.
5. **Safe Atomic Saves**: Cheat profiles save via atomic `.tmp` + `.bak` backups so a power loss never corrupts your saved cheats.
