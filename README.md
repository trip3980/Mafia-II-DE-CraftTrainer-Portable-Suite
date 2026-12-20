# Mafia II: Definitive Edition — Portable Trainer Suite

A clean, zero-install, 100% auditable single-player trainer for **Mafia II: Definitive Edition** (64-bit PC, Steam App ID `1030830`). No installers, no accounts, no background telemetry, and no DLL injection.

## Quick Start (30 Seconds)

1. **Back Up Your Saves First**: Click **Backup Saves** in the top bar before turning cheats on.
2. **Launch the Trainer & Game**:
   - **Windows**: Double-click **`Launch_Trainer_Windows.bat`** and click **Yes** on the Administrator prompt (required for 64-bit `ReadProcessMemory` / `WriteProcessMemory`). Click **Play (Steam)** or launch Mafia II from Steam and wait until the **Main Menu** loads.
   - **Linux / Steam Deck (Proton)**: Run `./launch_linux.sh`.
   - **macOS (CrossOver / Whisky)**: Double-click `launch_macos.command` (or export `scripts/trainer.lua` into your game's `pc/scripts/` folder).
3. **Find & Lock Any Cheat in 3 Clicks**:
   - **Money**: Click **💰 Money**, enter your exact dollars & cents (e.g. `142.50`), press **Enter**, spend cash once in-game, enter the new amount, press **Enter**, and double-click the match to add it (or click **`+$1k`** for an instant boost; open the in-game Map to refresh HUD cash).
   - **Ammo**: Click **🔫 Ammo**, enter your current magazine rounds (e.g. `7`), press **Enter**, fire one shot, enter `6`, press **Enter**, and double-click the match (or click **`+30`**).
   - **Health**: Click **❤️ Health**, click **Start Health Scan**, take damage once in-game, click **Took Damage**, and double-click the match (or click **`+100`**).
4. **In-Game Hotkeys & Audio Cues**:
   - **Click-to-Bind**: Click any hotkey badge (`F1` → `Press…`) and press **`F1`–`F8`** or **`Numpad 0`–`9`** to bind (`Backspace` / `Delete` clears, `Esc` cancels).
   - **Audio Confirmation**: Rising/falling two-tone audio chimes confirm toggles while playing full-screen (toggle **`Sound` / `Muted`** anytime).
   - **Story Panic Unfreeze (`F12` / `END`)**: Unfreezes all cheats before scripted story fistfights Vito is meant to lose.

## Local Verification & GitHub Releases

```bash
npm install
npm run lint
npm test
npm run build
python3 mafia2_trainer.py --self-test
```

Pushing a version tag (e.g. `git tag v1.0.0 && git push origin v1.0.0`) or triggering **Actions → Build Zero-Install Portable Mafia II DE CraftTrainer Releases** builds portable `.zip` packages for Windows x64, Linux x64, and macOS along with `SHA256SUMS.txt`.
