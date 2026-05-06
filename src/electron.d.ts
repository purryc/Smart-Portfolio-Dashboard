export {};

declare global {
  interface Window {
    dividendDashboard?: {
      selectFolder: () => Promise<string | null>;
    };
  }
}
