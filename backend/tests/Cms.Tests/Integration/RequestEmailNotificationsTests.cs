using System.Net;
using System.Net.Http.Json;
using Cms.Application.Cases.DTOs;
using Cms.Application.Contracts;
using Cms.Domain.Constants;
using Cms.Domain.Enums.Cases;
using Cms.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Cms.Tests.Integration;

public sealed class RequestEmailNotificationsTests
{
    [Fact]
    public async Task Request_submission_assignment_and_status_change_enqueue_safe_notifications_without_duplicates()
    {
        using var factory = new CmsWebApplicationFactory();
        await factory.EnsureSeededAsync();

        using var citizen = await factory.CreateAuthenticatedClientAsync(CmsWebApplicationFactory.CitizenEmail);
        using var staff = await factory.CreateAuthenticatedClientAsync(CmsWebApplicationFactory.OfficerEmail);

        const string secretCaseDetails = "CONFIDENTIAL_MEDICAL_INFO_DO_NOT_EMAIL";
        const string secretAccessibility = "CONFIDENTIAL_WHEELCHAIR_NOTE";

        // 1. Submit request -> enqueues Request.Submitted notification without sensitive details.
        var create = await citizen.PostAsJsonAsync("/api/v1/requests", new CreateRequestDto
        {
            Category = Category.Medicine,
            Urgency = Urgency.High,
            Description = secretCaseDetails,
            AccessibilityNeeds = secretAccessibility,
            Lat = 6.9271m,
            Lng = 79.8612m,
            Address = "Colombo 07",
            HouseholdSize = 3
        });
        Assert.Equal(HttpStatusCode.Created, create.StatusCode);
        var created = await create.Content.ReadFromJsonAsync<IdPayload>();
        Assert.NotNull(created);
        var requestId = created!.Id;

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CmsDbContext>();
            var submittedNotif = await db.OutboxMessages.AsNoTracking()
                .SingleAsync(m => m.EntityId == requestId && m.Type == OutboxEventTypes.NotificationSend);
            Assert.Contains("Request.Submitted", submittedNotif.Payload, StringComparison.Ordinal);
            Assert.Contains($"/my-reports/{requestId}", submittedNotif.Payload, StringComparison.Ordinal);
            Assert.DoesNotContain(secretCaseDetails, submittedNotif.Payload, StringComparison.Ordinal);
            Assert.DoesNotContain(secretAccessibility, submittedNotif.Payload, StringComparison.Ordinal);
        }

        // 2. Assign staff -> enqueues Request.Assigned once; re-assigning same staff does not duplicate.
        var staffId = Guid.NewGuid();
        var assign1 = await staff.PatchAsJsonAsync($"/api/v1/requests/{requestId}/assign", new { assignedToUserId = staffId });
        Assert.Equal(HttpStatusCode.NoContent, assign1.StatusCode);

        var assign2 = await staff.PatchAsJsonAsync($"/api/v1/requests/{requestId}/assign", new { assignedToUserId = staffId });
        Assert.Equal(HttpStatusCode.NoContent, assign2.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CmsDbContext>();
            var assignedCount = await db.OutboxMessages.AsNoTracking()
                .CountAsync(m => m.EntityId == requestId && m.Type == OutboxEventTypes.NotificationSend && m.Payload.Contains("Request.Assigned"));
            Assert.Equal(1, assignedCount);
        }

        // 3. Status transition -> enqueues Request.StatusChanged; saving unchanged status does not duplicate.
        var verify = await staff.PostAsJsonAsync($"/api/v1/requests/{requestId}/transition", new
        {
            to = "Verified",
            reason = "Verified by coordinator"
        });
        Assert.Equal(HttpStatusCode.NoContent, verify.StatusCode);

        var verifyAgain = await staff.PostAsJsonAsync($"/api/v1/requests/{requestId}/transition", new
        {
            to = "Verified",
            reason = "Repeated save"
        });
        Assert.Equal(HttpStatusCode.NoContent, verifyAgain.StatusCode);

        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CmsDbContext>();
            var statusCount = await db.OutboxMessages.AsNoTracking()
                .CountAsync(m => m.EntityId == requestId && m.Type == OutboxEventTypes.NotificationSend && m.Payload.Contains("Request.StatusChanged"));
            Assert.Equal(1, statusCount);
        }
    }

    [Fact]
    public async Task StaffAccess_submission_enqueues_acknowledgment_notification()
    {
        using var factory = new CmsWebApplicationFactory();
        await factory.EnsureSeededAsync();
        using var citizen = await factory.CreateAuthenticatedClientAsync(CmsWebApplicationFactory.CitizenEmail);

        var submit = await citizen.PostAsJsonAsync("/api/v1/staff-access/applications", new
        {
            fullName = "Applicant User",
            email = CmsWebApplicationFactory.CitizenEmail,
            organization = "Relief Org",
            designation = "Field Officer",
            requestedRole = RoleNames.VolunteerCoordinator,
            reason = "Coordinating local volunteers."
        });
        Assert.Equal(HttpStatusCode.Created, submit.StatusCode);
        var receipt = await submit.Content.ReadFromJsonAsync<IdPayload>();
        Assert.NotNull(receipt);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<CmsDbContext>();
        var notif = await db.OutboxMessages.AsNoTracking()
            .SingleAsync(m => m.EntityId == receipt!.Id && m.Type == OutboxEventTypes.NotificationSend);
        Assert.Contains("StaffAccess.ApplicationSubmitted", notif.Payload, StringComparison.Ordinal);
        Assert.Contains("/staff-access/status", notif.Payload, StringComparison.Ordinal);
    }

    private sealed record IdPayload(Guid Id);
}
