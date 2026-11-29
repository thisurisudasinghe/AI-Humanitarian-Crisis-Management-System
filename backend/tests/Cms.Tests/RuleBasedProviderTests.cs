
using System.Text.Json;
using Cms.Domain.Constants;
using Cms.Domain.Entities.Cases;
using Cms.Domain.Enums.Cases;
using Cms.Infrastructure.Services.AI;

namespace Cms.Tests;

public class RuleBasedProviderTests
{
    [Fact]
    public async Task MedicalEmergency_DetectsCategoryAndCriticalUrgency()
    {
        // Citizen accidentally selects Food and Low.
        var request = new Request
        {
            Id = Guid.NewGuid(),
            Category = Category.Food,
            Urgency = Urgency.Low,
            Description = "A person is unconscious and needs urgent medical help."
        };

        var provider = new RuleBasedProvider();

        var result = await provider.AnalyzeAsync(
            request,
            Array.Empty<Request>()
        );

        var classification = Assert.Single(
            result.Suggestions,
            suggestion => suggestion.Type == RecommendationTypes.Classification
        );

        using var categoryJson = JsonDocument.Parse(classification.PayloadJson);

        Assert.Equal(
            "Medicine",
            categoryJson.RootElement.GetProperty("category").GetString()
        );

        var priority = Assert.Single(
            result.Suggestions,
            suggestion => suggestion.Type == RecommendationTypes.Priority
        );

        using var priorityJson = JsonDocument.Parse(priority.PayloadJson);

        Assert.Equal(
            "Critical",
            priorityJson.RootElement.GetProperty("urgency").GetString()
        );

        Assert.Contains(
            result.Suggestions,
            suggestion => suggestion.Type == RecommendationTypes.Anomaly
        );

        // AI must not automatically modify the citizen's request.
        Assert.Equal(Category.Food, request.Category);
        Assert.Equal(Urgency.Low, request.Urgency);
    }

    [Fact]
    public async Task SimilarNearbyRequests_AreFlaggedAsDuplicates()
    {
        var existingRequest = new Request
        {
            Id = Guid.NewGuid(),
            Category = Category.Food,
            Urgency = Urgency.High,
            Description = "Family needs food water urgently",
            Lat = 6.9271m,
            Lng = 79.8612m,
            SubmittedAt = DateTime.UtcNow.AddMinutes(-30)
        };

        var newRequest = new Request
        {
            Id = Guid.NewGuid(),
            Category = Category.Food,
            Urgency = Urgency.Medium,
            Description = "Family urgently needs food water",
            Lat = 6.9272m,
            Lng = 79.8613m,
            SubmittedAt = DateTime.UtcNow
        };

        var provider = new RuleBasedProvider();

        var result = await provider.AnalyzeAsync(
            newRequest,
            new[] { existingRequest }
        );

        var duplicate = Assert.Single(
            result.Suggestions,
            suggestion => suggestion.Type == RecommendationTypes.Duplicate
        );

        using var json = JsonDocument.Parse(duplicate.PayloadJson);

        Assert.Equal(
            existingRequest.Id,
            json.RootElement.GetProperty("duplicateTargetId").GetGuid()
        );

        // Requests must remain separate until human review.
        Assert.NotEqual(existingRequest.Id, newRequest.Id);
    }

    [Fact]
    public async Task SimilarRequestsFarApart_AreNotFlaggedAsDuplicates()
    {
        var existingRequest = new Request
        {
            Id = Guid.NewGuid(),
            Category = Category.Food,
            Urgency = Urgency.High,
            Description = "Family needs food and water urgently",
            Lat = 6.9271m,
            Lng = 79.8612m,
            SubmittedAt = DateTime.UtcNow.AddMinutes(-30)
        };

        var newRequest = new Request
        {
            Id = Guid.NewGuid(),
            Category = Category.Food,
            Urgency = Urgency.High,
            Description = "Family needs food and water urgently",
            Lat = 7.2906m,
            Lng = 80.6337m,
            SubmittedAt = DateTime.UtcNow
        };

        var provider = new RuleBasedProvider();

        var result = await provider.AnalyzeAsync(
            newRequest,
            new[] { existingRequest }
        );

        Assert.DoesNotContain(
            result.Suggestions,
            suggestion => suggestion.Type == RecommendationTypes.Duplicate
        );
    }

    [Fact]
    public async Task RequestOlderThan24Hours_IsNotFlaggedAsDuplicate()
    {
        var existingRequest = new Request
        {
            Id = Guid.NewGuid(),
            Category = Category.Food,
            Urgency = Urgency.High,
            Description = "Family needs food and water urgently",
            Lat = 6.9271m,
            Lng = 79.8612m,
            SubmittedAt = DateTime.UtcNow.AddHours(-25)
        };

        var newRequest = new Request
        {
            Id = Guid.NewGuid(),
            Category = Category.Food,
            Urgency = Urgency.High,
            Description = "Family needs food and water urgently",
            Lat = 6.9271m,
            Lng = 79.8612m,
            SubmittedAt = DateTime.UtcNow
        };

        var provider = new RuleBasedProvider();

        var result = await provider.AnalyzeAsync(
            newRequest,
            new[] { existingRequest }
        );

        Assert.DoesNotContain(
            result.Suggestions,
            suggestion => suggestion.Type == RecommendationTypes.Duplicate
        );
    }

    [Fact]
    public async Task DifferentCategories_AreNotFlaggedAsDuplicates()
    {
        var existingRequest = new Request
        {
            Id = Guid.NewGuid(),
            Category = Category.Food,
            Urgency = Urgency.High,
            Description = "Family needs urgent assistance",
            Lat = 6.9271m,
            Lng = 79.8612m,
            SubmittedAt = DateTime.UtcNow.AddMinutes(-30)
        };

        var newRequest = new Request
        {
            Id = Guid.NewGuid(),
            Category = Category.Medicine,
            Urgency = Urgency.High,
            Description = "Family needs urgent assistance",
            Lat = 6.9271m,
            Lng = 79.8612m,
            SubmittedAt = DateTime.UtcNow
        };

        var provider = new RuleBasedProvider();

        var result = await provider.AnalyzeAsync(
            newRequest,
            new[] { existingRequest }
        );

        Assert.DoesNotContain(
            result.Suggestions,
            suggestion => suggestion.Type == RecommendationTypes.Duplicate
        );
    }



[Fact]
public async Task CarpetKeyword_DoesNotTriggerTransportClassification()
{
    var request = new Request
    {
        Id = Guid.NewGuid(),
        Category = Category.Shelter,
        Urgency = Urgency.Low,
        Description = "The carpet in our room is damaged."
    };

    var provider = new RuleBasedProvider();

    var result = await provider.AnalyzeAsync(
        request,
        Array.Empty<Request>()
    );

    var classification = Assert.Single(
        result.Suggestions,
        suggestion =>
            suggestion.Type == RecommendationTypes.Classification
    );

    using var json = JsonDocument.Parse(classification.PayloadJson);

    Assert.Equal(
        "Shelter",
        json.RootElement.GetProperty("category").GetString()
    );
}

}
