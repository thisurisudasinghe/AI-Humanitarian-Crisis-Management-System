using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using Cms.Application.Contracts;
using Cms.Application.DTOs.Authentication;
using Cms.Domain.Entities;
using Cms.Infrastructure.Data;
using Cms.Infrastructure.Security;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Cms.Tests.Integration;

public sealed class EmailVerificationTests
{
    [Fact]
    public async Task Registration_issues_hashed_token_sends_email_when_smtp_configured_and_keeps_unverified()
    {
        var sender = new RecordingEmailSender();
        using var baseFactory = new CmsWebApplicationFactory();
        await baseFactory.EnsureSeededAsync();
        using var factory = CreateSmtpEnabledFactory(baseFactory, sender);
        using var client = factory.CreateClient();

        var email = $"verify.reg.{Guid.NewGuid():N}@tests.local";
        var register = await client.PostAsJsonAsync("/api/v1/auth/register", new
        {
            fullName = "Verify User",
            email,
            phoneNumber = "0771234567",
            password = TestSecrets.Password
        });
        Assert.Equal(HttpStatusCode.Created, register.StatusCode);

        var sent = Assert.Single(sender.Sent);
        Assert.Equal("Account.WelcomeVerification", sent.TemplateKey);
        Assert.Contains("/verify-email?token=", sent.Body, StringComparison.Ordinal);

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<CmsDbContext>();
        var emailProtection = scope.ServiceProvider.GetRequiredService<EmailProtectionService>();
        var user = await db.Users.AsNoTracking()
            .SingleAsync(u => u.EmailHash == emailProtection.HashEmail(email));

        Assert.False(user.IsEmailVerified);

        var tokenRow = await db.EmailVerificationTokens.AsNoTracking()
            .SingleAsync(t => t.UserId == user.Id);
        Assert.Equal(64, tokenRow.TokenHash.Length);
        Assert.Null(tokenRow.UsedAt);
        Assert.True(tokenRow.ExpiresAt > DateTime.UtcNow.AddHours(23));

        var audits = await db.AuditEvents.AsNoTracking()
            .Where(a => a.ActorUserId == user.Id)
            .ToListAsync();
        Assert.DoesNotContain(audits, a => (a.Details ?? string.Empty).Contains("token=", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task VerifyEmail_marks_user_verified_and_rejects_reuse_invalid_and_expired_tokens()
    {
        var sender = new RecordingEmailSender();
        using var baseFactory = new CmsWebApplicationFactory();
        await baseFactory.EnsureSeededAsync();
        using var factory = CreateSmtpEnabledFactory(baseFactory, sender);
        using var client = factory.CreateClient();

        var email = $"verify.flow.{Guid.NewGuid():N}@tests.local";
        var register = await client.PostAsJsonAsync("/api/v1/auth/register", new
        {
            fullName = "Verify Flow User",
            email,
            phoneNumber = "0771234567",
            password = TestSecrets.Password
        });
        Assert.Equal(HttpStatusCode.Created, register.StatusCode);

        var sent = Assert.Single(sender.Sent);
        var plainToken = ExtractToken(sent.Body);

        // Invalid token is rejected.
        var invalid = await client.PostAsJsonAsync("/api/v1/auth/verify-email", new { token = "invalid-token" });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, invalid.StatusCode);

        // Valid token succeeds.
        var verified = await client.PostAsJsonAsync("/api/v1/auth/verify-email", new { token = plainToken });
        Assert.Equal(HttpStatusCode.OK, verified.StatusCode);
        var dto = await verified.Content.ReadFromJsonAsync<VerifyEmailResponseDto>();
        Assert.NotNull(dto);
        Assert.True(dto!.Verified);

        // Reuse is rejected.
        var reuse = await client.PostAsJsonAsync("/api/v1/auth/verify-email", new { token = plainToken });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, reuse.StatusCode);

        // Expired token is rejected.
        var expiredPlain = await InsertExpiredTokenAsync(factory, email);
        var expired = await client.PostAsJsonAsync("/api/v1/auth/verify-email", new { token = expiredPlain });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, expired.StatusCode);
    }

    [Fact]
    public async Task ResendVerification_invalidates_prior_token_and_rate_limits_excessive_requests()
    {
        var sender = new RecordingEmailSender();
        using var baseFactory = new CmsWebApplicationFactory();
        await baseFactory.EnsureSeededAsync();
        using var factory = CreateSmtpEnabledFactory(baseFactory, sender);
        using var client = factory.CreateClient();

        var email = $"verify.resend.{Guid.NewGuid():N}@tests.local";
        var register = await client.PostAsJsonAsync("/api/v1/auth/register", new
        {
            fullName = "Resend User",
            email,
            phoneNumber = "0771234567",
            password = TestSecrets.Password
        });
        Assert.Equal(HttpStatusCode.Created, register.StatusCode);
        var firstToken = ExtractToken(sender.Sent[0].Body);

        var resend = await client.PostAsJsonAsync("/api/v1/auth/resend-verification", new { email });
        Assert.Equal(HttpStatusCode.OK, resend.StatusCode);
        var secondToken = ExtractToken(sender.Sent[1].Body);

        // Prior token was invalidated when resend issued a new one.
        var oldAttempt = await client.PostAsJsonAsync("/api/v1/auth/verify-email", new { token = firstToken });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, oldAttempt.StatusCode);

        // New token works.
        var newAttempt = await client.PostAsJsonAsync("/api/v1/auth/verify-email", new { token = secondToken });
        Assert.Equal(HttpStatusCode.OK, newAttempt.StatusCode);

        // Exceeding rate limit (10 per 15 min on password-reset policy) returns 429.
        HttpStatusCode lastStatus = HttpStatusCode.OK;
        for (var i = 0; i < 12; i++)
        {
            var resp = await client.PostAsJsonAsync("/api/v1/auth/resend-verification", new { email = "nobody@example.test" });
            lastStatus = resp.StatusCode;
            if (lastStatus == HttpStatusCode.TooManyRequests) break;
        }
        Assert.Equal(HttpStatusCode.TooManyRequests, lastStatus);
    }

    [Fact]
    public async Task Smtp_failure_during_registration_does_not_fail_account_creation()
    {
        var failingSender = new FailingEmailSender();
        using var baseFactory = new CmsWebApplicationFactory();
        await baseFactory.EnsureSeededAsync();
        using var factory = CreateSmtpEnabledFactory(baseFactory, failingSender);
        using var client = factory.CreateClient();

        var email = $"verify.smtpfail.{Guid.NewGuid():N}@tests.local";
        var register = await client.PostAsJsonAsync("/api/v1/auth/register", new
        {
            fullName = "Smtp Fail User",
            email,
            phoneNumber = "0771234567",
            password = TestSecrets.Password
        });
        Assert.Equal(HttpStatusCode.Created, register.StatusCode);
    }

    private static WebApplicationFactory<Program> CreateSmtpEnabledFactory(
        CmsWebApplicationFactory baseFactory,
        INotificationSender sender)
    {
        return baseFactory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureAppConfiguration((_, config) =>
            {
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Smtp:Host"] = "smtp.tests.local"
                });
            });
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<INotificationSender>();
                services.AddSingleton(sender);
            });
        });
    }

    private static string ExtractToken(string? body)
    {
        var text = body ?? string.Empty;
        var marker = "/verify-email?token=";
        var idx = text.IndexOf(marker, StringComparison.Ordinal);
        Assert.True(idx >= 0, "Verification link missing from email body.");
        var rest = text[(idx + marker.Length)..];
        var end = rest.IndexOfAny(['\r', '\n', ' ']);
        var encoded = end >= 0 ? rest[..end] : rest;
        return Uri.UnescapeDataString(encoded);
    }

    private static async Task<string> InsertExpiredTokenAsync(WebApplicationFactory<Program> factory, string email)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<CmsDbContext>();
        var emailProtection = scope.ServiceProvider.GetRequiredService<EmailProtectionService>();
        var user = await db.Users.SingleAsync(u => u.EmailHash == emailProtection.HashEmail(email));

        var plain = "expired-token-" + Guid.NewGuid().ToString("N");
        var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(plain)));
        db.EmailVerificationTokens.Add(new EmailVerificationToken
        {
            UserId = user.Id,
            TokenHash = hash,
            ExpiresAt = DateTime.UtcNow.AddMinutes(-10),
            CreatedAt = DateTime.UtcNow.AddHours(-25)
        });
        await db.SaveChangesAsync();
        return plain;
    }

    private sealed class RecordingEmailSender : INotificationSender
    {
        public string Channel => "Email";
        public List<Notification> Sent { get; } = [];

        public Task SendAsync(Notification notification, CancellationToken cancellationToken = default)
        {
            Sent.Add(notification);
            return Task.CompletedTask;
        }
    }

    private sealed class FailingEmailSender : INotificationSender
    {
        public string Channel => "Email";

        public Task SendAsync(Notification notification, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("Simulated SMTP outage.");
    }
}
