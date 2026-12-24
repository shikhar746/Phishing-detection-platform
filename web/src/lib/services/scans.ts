// Scans against the Express API (api/src/routes/scans.routes.ts):
//   POST /api/scans/url    { url }      -> { scan: ScanResult }
//   POST /api/scans/email  { content }  -> { scan: ScanResult }
//   GET  /api/scans                     -> { scans: ScanResult[] }   (current user)
//   DELETE /api/scans/:id               -> 204                       (own scans only)
//   GET  /api/scans/stats               -> { stats: ScanStats, daily: DailyDetections[] }

import { USE_MOCKS } from "@/lib/config";
import { api } from "@/lib/api/client";
import { mockScanService } from "@/lib/mock/services/scans";
import { normalizeUrl, type DailyDetections, type ScanResult, type ScanStats } from "@phishlens/core";

export interface ScanService {
  scanUrl(url: string): Promise<ScanResult>;
  scanEmail(content: string): Promise<ScanResult>;
  history(): Promise<ScanResult[]>;
  remove(id: string): Promise<void>;
  stats(): Promise<{ stats: ScanStats; daily: DailyDetections[] }>;
}

const httpScanService: ScanService = {
  scanUrl: async (url) => (await api.post<{ scan: ScanResult }>("/api/scans/url", { url: normalizeUrl(url) })).scan,
  scanEmail: async (content) => (await api.post<{ scan: ScanResult }>("/api/scans/email", { content: content.trim() })).scan,
  history: async () => (await api.get<{ scans: ScanResult[] }>("/api/scans")).scans,
  remove: (id) => api.delete(`/api/scans/${id}`),
  stats: () => api.get("/api/scans/stats"),
};

export const scanService: ScanService = USE_MOCKS ? mockScanService : httpScanService;
