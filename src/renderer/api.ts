import type { PanelApi } from '../shared/api';

declare global {
  interface Window {
    panelApi: PanelApi;
  }
}

export const api: PanelApi = window.panelApi;
