import fs from 'node:fs';
import { Config } from '@remotion/cli/config';

const PLAYWRIGHT_CHROME =
  '/home/rajeevchourey/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';

Config.setVideoImageFormat('jpeg');
Config.setOverwriteOutput(true);
Config.setCodec('h264');
Config.setPixelFormat('yuv420p');
Config.setCrf(18);
Config.setChromiumOpenGlRenderer('angle');

if (fs.existsSync(PLAYWRIGHT_CHROME)) {
  Config.setBrowserExecutable(PLAYWRIGHT_CHROME);
}
