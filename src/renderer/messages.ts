import { formatAccelerator } from '../shared/accelerator';

export const hotkeyFailMessage = (acc: string) =>
  `ホットキー「${formatAccelerator(acc)}」を登録できませんでした（他のアプリが使用中の可能性があります）`;
export const launchFailMessage = (error: string) => `起動できませんでした: ${error}`;
