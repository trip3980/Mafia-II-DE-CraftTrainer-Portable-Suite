import windowsBat from '../../Launch_Trainer_Windows.bat?raw';
import pythonTrainer from '../../mafia2_trainer.py?raw';
import linuxSh from '../../launch_linux.sh?raw';
import macosCommand from '../../launch_macos.command?raw';
import githubWorkflowYml from '../../.github/workflows/build-portable.yml?raw';
import readmeMd from '../../README.md?raw';
import securityMd from '../../SECURITY.md?raw';
import licenseTxt from '../../LICENSE?raw';
import gitignoreTxt from '../../.gitignore?raw';
import type { PortableTrainerZipSources } from '../lib/trainerPackageZip';

export const LIVE_PORTABLE_ZIP_SOURCES: PortableTrainerZipSources = {
  windowsBat,
  pythonTrainer,
  linuxSh,
  macosCommand,
  githubWorkflowYml,
  readmeMd,
  securityMd,
  licenseTxt,
  gitignoreTxt,
};
