using Cms.Domain.Entities.Cases;
using Cms.Domain.Enums.Cases;
using Cms.Infrastructure.Services;

namespace Cms.Tests;

public sealed class DemandForecastServiceTests
{
    [Theory]
    [InlineData(6, 7)]
    [InlineData(366, 7)]
    [InlineData(14, 0)]
    [InlineData(14, 31)]
    public async Task GetAsync_InvalidPeriods_ThrowsException(int historyDays, int forecastDays)
    {
        using var db = TestDb.Create();
        var service = new DemandForecastService(db);

        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(
            () => service.GetAsync(historyDays, forecastDays, null, null));
    }

    [Fact]
    public async Task GetAsync_ExcludesMergedRequests()
    {
        using var db = TestDb.Create();
        var originalId = Guid.NewGuid();
        var now = DateTime.UtcNow;

        db.Requests.AddRange(
            new Request
            {
                Id = originalId,
                RequesterUserId = Guid.NewGuid(),
                Category = Category.Food,
                Urgency = Urgency.High,
                Status = RequestStatus.Submitted,
                SubmittedAt = now.AddDays(-2)
            },
            new Request
            {
                Id = Guid.NewGuid(),
                RequesterUserId = Guid.NewGuid(),
                Category = Category.Food,
                Urgency = Urgency.High,
                Status = RequestStatus.Submitted,
                SubmittedAt = now.AddDays(-2),
                MergedIntoRequestId = originalId
            });

        await db.SaveChangesAsync();

        var service = new DemandForecastService(db);
        var forecast = await service.GetAsync(14, 7, null, null);

        var food = Assert.Single(
            forecast.Categories,
            item => item.Category == Category.Food.ToString());

        Assert.Equal(1, food.HistoricalRequests);
        Assert.Equal(1, food.PredictedRequests);
    }

    [Fact]
    public async Task GetAsync_FiltersByCrisisAndArea()
    {
        using var db = TestDb.Create();
        var crisisId = Guid.NewGuid();
        var areaId = Guid.NewGuid();
        var now = DateTime.UtcNow;

        db.Requests.AddRange(
            new Request
            {
                Id = Guid.NewGuid(),
                RequesterUserId = Guid.NewGuid(),
                CrisisId = crisisId,
                AreaId = areaId,
                Category = Category.Food,
                Urgency = Urgency.High,
                Status = RequestStatus.Submitted,
                SubmittedAt = now.AddDays(-2)
            },
            new Request
            {
                Id = Guid.NewGuid(),
                RequesterUserId = Guid.NewGuid(),
                CrisisId = Guid.NewGuid(),
                AreaId = areaId,
                Category = Category.Food,
                Urgency = Urgency.High,
                Status = RequestStatus.Submitted,
                SubmittedAt = now.AddDays(-2)
            },
            new Request
            {
                Id = Guid.NewGuid(),
                RequesterUserId = Guid.NewGuid(),
                CrisisId = crisisId,
                AreaId = Guid.NewGuid(),
                Category = Category.Food,
                Urgency = Urgency.High,
                Status = RequestStatus.Submitted,
                SubmittedAt = now.AddDays(-2)
            });

        await db.SaveChangesAsync();

        var service = new DemandForecastService(db);
        var forecast = await service.GetAsync(14, 7, crisisId, areaId);

        var food = Assert.Single(
            forecast.Categories,
            item => item.Category == Category.Food.ToString());

        Assert.Equal(1, food.HistoricalRequests);
        Assert.Equal(1, food.PredictedRequests);
    }

    [Fact]
    public async Task GetAsync_NoHistoricalRequests_PredictsZero()
    {
        using var db = TestDb.Create();
        var service = new DemandForecastService(db);

        var forecast = await service.GetAsync(14, 7, null, null);

        Assert.All(forecast.Categories, item =>
        {
            Assert.Equal(0, item.HistoricalRequests);
            Assert.Equal(0d, item.AverageDailyRequests);
            Assert.Equal(0, item.PredictedRequests);
        });
    }

    [Fact]
    public async Task GetAsync_UsesHistoricalDailyAverage()
    {
        using var db = TestDb.Create();
        var now = DateTime.UtcNow;

        for (var i = 0; i < 14; i++)
        {
            db.Requests.Add(new Request
            {
                Id = Guid.NewGuid(),
                RequesterUserId = Guid.NewGuid(),
                Category = Category.Food,
                Urgency = Urgency.High,
                Status = RequestStatus.Submitted,
                SubmittedAt = now.AddDays(-i).AddHours(-1)
            });
        }

        await db.SaveChangesAsync();

        var service = new DemandForecastService(db);
        var forecast = await service.GetAsync(14, 7, null, null);

        var food = Assert.Single(
            forecast.Categories,
            item => item.Category == Category.Food.ToString());

        Assert.Equal(14, food.HistoricalRequests);
        Assert.Equal(1d, food.AverageDailyRequests);
        Assert.Equal(7, food.PredictedRequests);
    }
}





