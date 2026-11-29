namespace Cms.Application.DTOs.Kpi;

public sealed record DemandForecastItemDto(string Category, int HistoricalRequests, double AverageDailyRequests, int PredictedRequests);
public sealed record DemandForecastDto(DateTime GeneratedAtUtc, DateTime HistoryFromUtc, DateTime HistoryToUtc, int HistoryDays, int ForecastDays, string Method, IReadOnlyList<DemandForecastItemDto> Categories);
