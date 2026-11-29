using Cms.Application.DTOs.Kpi;
namespace Cms.Application.Interfaces;
public interface IDemandForecastService
{
    Task<DemandForecastDto> GetAsync(int historyDays, int forecastDays, Guid? crisisId, Guid? areaId, CancellationToken cancellationToken = default);
}
