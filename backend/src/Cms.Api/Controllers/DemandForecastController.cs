using Cms.Application.DTOs.Kpi;
using Cms.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Cms.Api.Controllers;

[ApiController]
[Route("api/v1/reports/demand-forecast")]
[Authorize(Policy = "KpiViewer")]
public sealed class DemandForecastController : ControllerBase
{
    private readonly IDemandForecastService _service;
    public DemandForecastController(IDemandForecastService service) => _service = service;

    [HttpGet]
    [ProducesResponseType(typeof(DemandForecastDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<DemandForecastDto>> Get(
        [FromQuery] int historyDays = 30, [FromQuery] int forecastDays = 7,
        [FromQuery] Guid? crisisId = null, [FromQuery] Guid? areaId = null,
        CancellationToken cancellationToken = default)
    {
        if (historyDays is < 7 or > 365 || forecastDays is < 1 or > 30)
            return BadRequest(new { message = "historyDays must be 7-365 and forecastDays must be 1-30." });
        return Ok(await _service.GetAsync(historyDays, forecastDays, crisisId, areaId, cancellationToken));
    }
}
