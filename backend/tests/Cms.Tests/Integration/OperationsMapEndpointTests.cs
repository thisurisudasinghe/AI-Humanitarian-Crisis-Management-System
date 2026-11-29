using System.Net;
using System.Net.Http.Json;
using Cms.Domain.Constants;
using Cms.Domain.Entities;
using Cms.Infrastructure.Data;
using Cms.Infrastructure.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Cms.Tests.Integration;

public sealed class OperationsMapEndpointTests
{
    [Fact]
    public async Task ShelterAdmin_gets_permitted_layers_and_403_for_restricted_layers()
    {
        using var factory = new CmsWebApplicationFactory();
        using var shelterAdmin = await CreateUserWithRoleAsync(factory, RoleNames.ShelterAdmin);

        Assert.Equal(HttpStatusCode.OK, (await shelterAdmin.GetAsync("/api/v1/shelters/public")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await shelterAdmin.GetAsync("/api/v1/public/service-centres")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await shelterAdmin.GetAsync("/api/v1/operations/areas")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await shelterAdmin.GetAsync("/api/v1/resources/types")).StatusCode);

        // Restricted layers must remain protected with 403 Forbidden.
        Assert.Equal(HttpStatusCode.Forbidden, (await shelterAdmin.GetAsync("/api/v1/inventories")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await shelterAdmin.GetAsync("/api/v1/volunteers")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await shelterAdmin.GetAsync("/api/v1/volunteer-tasks")).StatusCode);
    }

    [Fact]
    public async Task EmergencyCoordinator_can_access_all_operations_map_layers()
    {
        using var factory = new CmsWebApplicationFactory();
        using var coordinator = await CreateUserWithRoleAsync(factory, RoleNames.EmergencyCoordinator);

        Assert.Equal(HttpStatusCode.OK, (await coordinator.GetAsync("/api/v1/shelters/public")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await coordinator.GetAsync("/api/v1/public/service-centres")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await coordinator.GetAsync("/api/v1/operations/areas")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await coordinator.GetAsync("/api/v1/resources/types")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await coordinator.GetAsync("/api/v1/inventories")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await coordinator.GetAsync("/api/v1/volunteers")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await coordinator.GetAsync("/api/v1/volunteer-tasks")).StatusCode);
    }

    [Fact]
    public async Task Citizen_receives_403_for_internal_operations_map_layers()
    {
        using var factory = new CmsWebApplicationFactory();
        using var citizen = await CreateUserWithRoleAsync(factory, RoleNames.Citizen);

        Assert.Equal(HttpStatusCode.Forbidden, (await citizen.GetAsync("/api/v1/operations/areas")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await citizen.GetAsync("/api/v1/inventories")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await citizen.GetAsync("/api/v1/volunteers")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await citizen.GetAsync("/api/v1/volunteer-tasks")).StatusCode);
    }

    [Fact]
    public async Task Geocode_whitespace_returns_422_validation_error()
    {
        using var factory = new CmsWebApplicationFactory();
        await factory.EnsureSeededAsync();
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/api/v1/geo/geocode?address=%20%20%20");
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
    }

    private static async Task<HttpClient> CreateUserWithRoleAsync(
        CmsWebApplicationFactory factory,
        string roleName)
    {
        await factory.EnsureSeededAsync();
        var email = $"map.{roleName.ToLowerInvariant()}.{Guid.NewGuid():N}@tests.local";

        using var registration = factory.CreateClient();
        var created = await registration.PostAsJsonAsync("/api/v1/auth/register", new
        {
            fullName = $"Map {roleName}",
            email,
            phoneNumber = "0771234567",
            password = TestSecrets.Password
        });
        created.EnsureSuccessStatusCode();

        if (roleName != RoleNames.Citizen)
        {
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<CmsDbContext>();
            var emailProtection = scope.ServiceProvider.GetRequiredService<EmailProtectionService>();
            var role = await db.Roles.SingleAsync(r => r.Name == roleName);
            var user = await db.Users.SingleAsync(u => u.EmailHash == emailProtection.HashEmail(email));
            db.UserRoles.Add(new UserRole { UserId = user.Id, RoleId = role.Id });
            await db.SaveChangesAsync();
        }

                await factory.VerifyTestUserEmailAsync(email);

        return await factory.CreateAuthenticatedClientAsync(email);
    }
}
