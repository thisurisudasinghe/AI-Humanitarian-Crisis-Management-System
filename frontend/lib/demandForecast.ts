import { api } from "@/lib/api";

export interface DemandForecastItem {
  category: string;
  historicalRequests: number;
  averageDailyRequests: number;
  predictedRequests: number;
}
export interface DemandForecast {
  generatedAtUtc: string;
  historyFromUtc: string;
  historyToUtc: string;
  historyDays: number;
  forecastDays: number;
  method: string;
  categories: DemandForecastItem[];
}
export function fetchDemandForecast(historyDays = 30, forecastDays = 7): Promise<DemandForecast> {
  if (!Number.isInteger(historyDays) || historyDays < 7 || historyDays > 365 ||
      !Number.isInteger(forecastDays) || forecastDays < 1 || forecastDays > 30) {
    throw new Error("Invalid forecast period");
  }
  return api<DemandForecast>(`/api/v1/reports/demand-forecast?historyDays=${historyDays}&forecastDays=${forecastDays}`);
}
