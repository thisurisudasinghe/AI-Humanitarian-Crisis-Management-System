using Cms.Application.DTOs.Kpi;
using Cms.Application.Interfaces;
using Cms.Domain.Enums.Cases;
using Cms.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace Cms.Infrastructure.Services;

/// <summary>Explainable baseline forecast of assistance request counts, not resource quantities.</summary>
public sealed class DemandForecastService : IDemandForecastService
{
    private readonly CmsDbContext _db;
    public DemandForecastService(CmsDbContext db) => _db = db;

    public async Task<DemandForecastDto> GetAsync(int historyDays, int forecastDays, Guid? crisisId, Guid? areaId, CancellationToken cancellationToken = default)
    {
        if (historyDays is < 7 or > 365 || forecastDays is < 1 or > 30)
            throw new ArgumentOutOfRangeException(nameof(historyDays), "History must be 7-365 days and forecast must be 1-30 days.");
        var now = DateTime.UtcNow;
        var from = now.AddDays(-historyDays);
        var query = _db.Requests.AsNoTracking().Where(r => r.SubmittedAt >= from && r.SubmittedAt < now && r.MergedIntoRequestId == null);
        if (crisisId.HasValue) query = query.Where(r => r.CrisisId == crisisId.Value);
        if (areaId.HasValue) query = query.Where(r => r.AreaId == areaId.Value);
        var counts = await query.GroupBy(r => r.Category)
            .Select(g => new { Category = g.Key, Count = g.Count() })
            .ToDictionaryAsync(x => x.Category, x => x.Count, cancellationToken);
        var items = Enum.GetValues<Category>().Select(category =>
        {
            var count = counts.GetValueOrDefault(category);
            return new DemandForecastItemDto(category.ToString(), count,
                Math.Round((double)count / historyDays, 2),
                (int)Math.Ceiling((double)count * forecastDays / historyDays));
        }).ToArray();
        return new DemandForecastDto(now, from, now, historyDays, forecastDays,
            "Historical daily mean (rounded up); request counts, not supply quantities", items);
    }
}
