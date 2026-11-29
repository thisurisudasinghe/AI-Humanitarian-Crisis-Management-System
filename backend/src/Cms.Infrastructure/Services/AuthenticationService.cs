using System.Security.Cryptography;
using System.Text;
using Cms.Application.Common;
using Cms.Application.Contracts;
using Cms.Application.DTOs;
using Cms.Application.DTOs.Authentication;
using Cms.Application.Interfaces;
using Cms.Domain.Constants;
using Cms.Domain.Entities;
using Cms.Domain.Enums;
using Cms.Infrastructure.Authentication;
using Cms.Infrastructure.Data;
using Cms.Infrastructure.Notifications;
using Cms.Infrastructure.Security;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Cms.Infrastructure.Services;

/// <summary>
/// Identity and access implementation for M1. Emails are encrypted at rest and
/// looked up by a deterministic HMAC; refresh tokens are stored as SHA-256 hashes.
/// </summary>
public sealed class AuthenticationService : IAuthenticationService
{
    private readonly CmsDbContext _db;
    private readonly IConfiguration _configuration;
    private readonly ICurrentUser _currentUser;
    private readonly IAuditLogger _auditLogger;
    private readonly JwtTokenService _jwtTokenService;
    private readonly EmailProtectionService _emailProtection;
    private readonly PasswordHashingService _passwordHashing;
    private readonly IDateTimeService _dateTimeService;
    private readonly INotificationSender _notificationSender;
    private readonly SmtpOptions _smtpOptions;
    private readonly ILogger<AuthenticationService>? _logger;

    public AuthenticationService(
        CmsDbContext db,
        IConfiguration configuration,
        ICurrentUser currentUser,
        IAuditLogger auditLogger,
        JwtTokenService jwtTokenService,
        EmailProtectionService emailProtection,
        PasswordHashingService passwordHashing,
        IDateTimeService dateTimeService,
        INotificationSender notificationSender,
        IOptions<SmtpOptions> smtpOptions,
        ILogger<AuthenticationService>? logger = null)
    {
        _db = db;
        _configuration = configuration;
        _currentUser = currentUser;
        _auditLogger = auditLogger;
        _jwtTokenService = jwtTokenService;
        _emailProtection = emailProtection;
        _passwordHashing = passwordHashing;
        _dateTimeService = dateTimeService;
        _notificationSender = notificationSender;
        _smtpOptions = smtpOptions.Value;
        _logger = logger;
    }

    public async Task<RegistrationResponseDto> RegisterAsync(
        RegisterRequestDto request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        var fullName = (request.FullName ?? string.Empty).Trim();
        var email = NormalizeEmail(request.Email);
        var password = request.Password ?? string.Empty;
        var normalizedPhone = NormalizePhoneNumber(request.PhoneNumber);

        var errors = new Dictionary<string, string[]>();
        if (fullName.Length == 0)
        {
            errors[nameof(request.FullName)] = ["Full name is required."];
        }

        if (!IsValidEmail(email))
        {
            errors[nameof(request.Email)] = ["A valid email address is required."];
        }

        if (normalizedPhone is null)
        {
            errors[nameof(request.PhoneNumber)] = ["Enter a valid Sri Lankan phone number (07XXXXXXXX or +947XXXXXXXX)."];
        }

        if (password.Length < 8 || password.Length > 128)
        {
            errors[nameof(request.Password)] = ["Password must be between 8 and 128 characters."];
        }

        var requestedPurpose = NormalizeAccountPurpose(request.AccountPurpose);
        if (requestedPurpose is not null && !IsAllowedPublicPurpose(requestedPurpose))
        {
            errors[nameof(request.AccountPurpose)] =
                ["Select a valid public account purpose."];
        }

        if (errors.Count > 0)
        {
            throw new ValidationException("Registration details are invalid.", errors);
        }

        var emailHash = _emailProtection.HashEmail(email);

        if (await _db.Users.AnyAsync(user => user.EmailHash == emailHash, cancellationToken))
        {
            throw new ConflictException(
                "An account with this email address already exists.",
                "EMAIL_ALREADY_EXISTS");
        }

        var roleNames = ResolvePublicRegistrationRoles(requestedPurpose);
        var roles = await _db.Roles
            .Where(role => roleNames.Contains(role.Name))
            .ToListAsync(cancellationToken);

        var missingRole = roleNames.FirstOrDefault(name => roles.All(role => role.Name != name));
        if (missingRole is not null)
        {
            throw new DomainException(
                $"The {missingRole} role has not been seeded.",
                "ROLE_NOT_CONFIGURED");
        }

        var now = _dateTimeService.UtcNow;
        var (firstName, lastName) = SplitName(fullName);

        var user = new User
        {
            FirstName = firstName,
            LastName = lastName,
            PhoneNumber = normalizedPhone!,
            EmailEncrypted = _emailProtection.EncryptEmail(email),
            EmailHash = emailHash,
            PasswordHash = _passwordHashing.HashPassword(new User(), password),
            IsEmailVerified = false,
            Status = UserStatus.Active,
            CreatedAt = now,
            UserRoles = roles.Select(role => new UserRole
            {
                RoleId = role.Id,
                AssignedAt = now
            }).ToList()
        };

        _db.Users.Add(user);
        await _db.SaveChangesAsync(cancellationToken);

        if (roleNames.Contains(RoleNames.Donor))
        {
            await EnsureDonorProfileAsync(user, email, cancellationToken);
        }

        // No authentication tokens are issued before email verification.

        await _auditLogger.LogAsync(
            user.Id,
            AuditActions.UserRegistered,
            "identity.User",
            user.Id.ToString(),
            new { email, accountPurpose = requestedPurpose ?? RoleNames.Citizen, roles = roleNames },
            cancellationToken);

        await IssueAndSendEmailVerificationAsync(user, isRegistration: true, cancellationToken);

        return new RegistrationResponseDto();
    }

    public async Task<AuthResponseDto> LoginAsync(
        LoginRequestDto request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        var email = NormalizeEmail(request.Email);
        var password = request.Password ?? string.Empty;

        if (!IsValidEmail(email) || password.Length == 0)
        {
            throw new ValidationException(
                "A valid email address and password are required.",
                new Dictionary<string, string[]>
                {
                    [nameof(request.Email)] = ["A valid email address is required."],
                    [nameof(request.Password)] = ["Password is required."]
                });
        }

        var emailHash = _emailProtection.HashEmail(email);

        var user = await _db.Users
            .Include(candidate => candidate.UserRoles)
                .ThenInclude(userRole => userRole.Role)
            .SingleOrDefaultAsync(
                candidate => candidate.EmailHash == emailHash,
                cancellationToken);

        if (user is null ||
            !_passwordHashing.VerifyPassword(user, user.PasswordHash, password))
        {
            await _auditLogger.LogAsync(
                user?.Id,
                AuditActions.UserLoggedIn,
                "identity.User",
                user?.Id.ToString(),
                new { email, outcome = "FailedInvalidCredentials" },
                cancellationToken);

            throw new UnauthorizedAccessException("Invalid email or password.");
        }

        if (user.Status != UserStatus.Active)
        {
            await _auditLogger.LogAsync(
                user.Id,
                AuditActions.UserLoggedIn,
                "identity.User",
                user.Id.ToString(),
                new { email, outcome = "FailedInactiveAccount" },
                cancellationToken);

            throw new UnauthorizedAccessException("This account is not active.");
        }

        if (!user.IsEmailVerified)
{
    await _auditLogger.LogAsync(
        user.Id,
        AuditActions.UserLoggedIn,
        "identity.User",
        user.Id.ToString(),
        new { outcome = "FailedEmailNotVerified" },
        cancellationToken);

    throw new UnauthorizedAccessException(
        "Please verify your email address before logging in.");
}

        user.LastLoginAt = _dateTimeService.UtcNow;
        await _db.SaveChangesAsync(cancellationToken);

        var response = await IssueTokensAsync(user, email, cancellationToken);

        await _auditLogger.LogAsync(
            user.Id,
            AuditActions.UserLoggedIn,
            "identity.User",
            user.Id.ToString(),
            new { email, outcome = "Success" },
            cancellationToken);

        return response;
    }

    public async Task<AuthResponseDto> RefreshTokenAsync(
        string refreshToken,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(refreshToken))
        {
            throw new ValidationException(
                "A refresh token is required.",
                new Dictionary<string, string[]>
                {
                    ["RefreshToken"] = ["A refresh token is required."]
                });
        }

        var presentedHash = HashRefreshToken(refreshToken);
        var now = _dateTimeService.UtcNow;

        var stored = await _db.RefreshTokens
            .Include(token => token.User)
                .ThenInclude(user => user.UserRoles)
                    .ThenInclude(userRole => userRole.Role)
            .SingleOrDefaultAsync(
                token => token.TokenHash == presentedHash,
                cancellationToken);

        if (stored is null)
        {
            await _auditLogger.LogAsync(
                null,
                "User.RefreshFailed",
                "identity.RefreshToken",
                null,
                new { outcome = "UnknownToken" },
                cancellationToken);

            throw new UnauthorizedAccessException("The refresh token is invalid.");
        }

        if (stored.IsRevoked || stored.ExpiresAt <= now)
        {
            // The token was already rotated. Revoke every live token for the user
            // so a stolen token cannot be replayed.
            var liveTokens = await _db.RefreshTokens
                .Where(token => token.UserId == stored.UserId && !token.IsRevoked)
                .ToListAsync(cancellationToken);

            foreach (var liveToken in liveTokens)
            {
                liveToken.IsRevoked = true;
            }

            await _db.SaveChangesAsync(cancellationToken);

            await _auditLogger.LogAsync(
                stored.UserId,
                "User.RefreshReuseDetected",
                "identity.RefreshToken",
                stored.Id.ToString(),
                new { outcome = "ChainRevoked" },
                cancellationToken);

            throw new UnauthorizedAccessException("The refresh token is no longer valid.");
        }

        if (stored.User.Status != UserStatus.Active)
        {
            throw new UnauthorizedAccessException("This account is not active.");
        }

        if (!stored.User.IsEmailVerified)
        {
            throw new UnauthorizedAccessException(
                "Please verify your email address before logging in.");
        }

        stored.IsRevoked = true;

        var replacement = CreateRefreshToken(stored.UserId, now, out var replacementToken);
        _db.RefreshTokens.Add(replacement);

        await _db.SaveChangesAsync(cancellationToken);

        var email = DecryptEmail(stored.User.EmailEncrypted);
        var response = BuildAuthResponse(stored.User, email, replacementToken);

        await _auditLogger.LogAsync(
            stored.UserId,
            "User.Refreshed",
            "identity.RefreshToken",
            replacement.Id.ToString(),
            new { outcome = "Rotated" },
            cancellationToken);

        return response;
    }

    public async Task LogoutAsync(
        string refreshToken,
        CancellationToken cancellationToken = default)
    {
        var actorUserId = _currentUser.UserId;

        if (string.IsNullOrWhiteSpace(refreshToken))
        {
            throw new ValidationException(
                "A refresh token is required.",
                new Dictionary<string, string[]>
                {
                    ["RefreshToken"] = ["A refresh token is required."]
                });
        }

        var presentedHash = HashRefreshToken(refreshToken);

        var stored = await _db.RefreshTokens
            .SingleOrDefaultAsync(
                token => token.TokenHash == presentedHash,
                cancellationToken);

        if (stored is not null)
        {
            actorUserId ??= stored.UserId;

            if (!stored.IsRevoked)
            {
                stored.IsRevoked = true;
                await _db.SaveChangesAsync(cancellationToken);
            }
        }

        await _auditLogger.LogAsync(
            actorUserId,
            AuditActions.UserLoggedOut,
            "identity.RefreshToken",
            stored?.Id.ToString(),
            new { outcome = stored is null ? "UnknownToken" : "Revoked" },
            cancellationToken);
    }

    public async Task<CurrentUserDto> GetCurrentUserAsync(
        CancellationToken cancellationToken = default)
    {
        var userId = _currentUser.UserId
            ?? throw new UnauthorizedAccessException("Authentication is required.");

        var user = await LoadUserAsync(
            query => query.Where(candidate => candidate.Id == userId),
            cancellationToken)
            ?? throw new UnauthorizedAccessException("The authenticated user no longer exists.");

        if (user.Status != UserStatus.Active)
        {
            throw new UnauthorizedAccessException("This account is not active.");
        }

        return new CurrentUserDto
        {
            UserId = user.Id,
            FullName = $"{user.FirstName} {user.LastName}".Trim(),
            Email = DecryptEmail(user.EmailEncrypted),
            Roles = GetRoleNames(user)
        };
    }

    public async Task<AuthResponseDto> EnrollPublicRoleAsync(
        string purpose,
        CancellationToken cancellationToken = default)
    {
        var userId = _currentUser.UserId
            ?? throw new UnauthorizedAccessException("Authentication is required.");

        var normalized = NormalizeAccountPurpose(purpose);
        if (normalized is null || !IsAllowedPublicPurpose(normalized))
        {
            throw new ValidationException(
                "Only public participation roles can be added to an existing account.",
                new Dictionary<string, string[]>
                {
                    [nameof(purpose)] = ["Select a valid public participation role."]
                });
        }

        var user = await _db.Users
            .Include(candidate => candidate.UserRoles)
                .ThenInclude(userRole => userRole.Role)
            .SingleOrDefaultAsync(candidate => candidate.Id == userId, cancellationToken)
            ?? throw new UnauthorizedAccessException("The authenticated user no longer exists.");

        if (user.Status != UserStatus.Active)
        {
            throw new UnauthorizedAccessException("This account is not active.");
        }

        var email = DecryptEmail(user.EmailEncrypted);

        // Idempotent: re-selecting an existing participation role changes no
        // role, but still returns fresh tokens so the caller sees the role
        // immediately in the current session.
        if (user.UserRoles.Any(userRole =>
                userRole.Role is not null && userRole.Role.Name == normalized))
        {
            return await IssueTokensAsync(user, email, cancellationToken);
        }

        var role = await _db.Roles
            .SingleOrDefaultAsync(candidate => candidate.Name == normalized, cancellationToken)
            ?? throw new DomainException(
                $"The {normalized} role has not been seeded.",
                "ROLE_NOT_CONFIGURED");

        user.UserRoles.Add(new UserRole
        {
            RoleId = role.Id,
            Role = role,
            UserId = user.Id,
            AssignedAt = _dateTimeService.UtcNow
        });

        await _db.SaveChangesAsync(cancellationToken);

        if (normalized == RoleNames.Donor)
        {
            await EnsureDonorProfileAsync(user, email, cancellationToken);
        }

        await _auditLogger.LogAsync(
            user.Id,
            AuditActions.UserRoleChanged,
            "identity.User",
            user.Id.ToString(),
            new { role = normalized, source = "PublicPortal" },
            cancellationToken);

        // Access-token claims are immutable, so the enrolment response must
        // carry a freshly signed token for the new role to take effect.
        return await IssueTokensAsync(user, email, cancellationToken);
    }

    public async Task<ForgotPasswordResponseDto> ForgotPasswordAsync(
        ForgotPasswordRequestDto request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        var email = NormalizeEmail(request.Email);
        if (!IsValidEmail(email))
        {
            throw new ValidationException(
                "A valid email address is required.",
                new Dictionary<string, string[]>
                {
                    [nameof(request.Email)] = ["A valid email address is required."]
                });
        }

        var emailDeliveryConfigured = !string.IsNullOrWhiteSpace(_smtpOptions.Host);
        var genericResponse = new ForgotPasswordResponseDto
        {
            EmailDeliveryConfigured = emailDeliveryConfigured,
            Message = emailDeliveryConfigured
                ? "If an account with that email address exists, a password reset link has been sent."
                : "Email delivery is not configured for this environment. Password reset email could not be sent."
        };

        var emailHash = _emailProtection.HashEmail(email);
        var user = await _db.Users
            .SingleOrDefaultAsync(candidate => candidate.EmailHash == emailHash, cancellationToken);

        if (user is null || user.Status != UserStatus.Active)
        {
            await _auditLogger.LogAsync(
                user?.Id,
                AuditActions.PasswordResetRequested,
                "identity.User",
                user?.Id.ToString(),
                new { outcome = user is null ? "UnknownEmail" : "InactiveAccount" },
                cancellationToken);

            return genericResponse;
        }

        var now = _dateTimeService.UtcNow;
        var activeTokens = await _db.PasswordResetTokens
            .Where(token => token.UserId == user.Id && token.UsedAt == null && token.ExpiresAt > now)
            .ToListAsync(cancellationToken);

        foreach (var activeToken in activeTokens)
        {
            activeToken.UsedAt = now;
            activeToken.UpdatedAt = now;
        }

        var plainToken = CreateSecureToken();
        var resetToken = new PasswordResetToken
        {
            UserId = user.Id,
            TokenHash = HashRefreshToken(plainToken),
            ExpiresAt = now.AddMinutes(30),
            CreatedAt = now
        };

        _db.PasswordResetTokens.Add(resetToken);
        await _db.SaveChangesAsync(cancellationToken);

        await _auditLogger.LogAsync(
            user.Id,
            AuditActions.PasswordResetRequested,
            "identity.User",
            user.Id.ToString(),
            new { outcome = emailDeliveryConfigured ? "Issued" : "IssuedWithoutEmailDelivery" },
            cancellationToken);

        if (!emailDeliveryConfigured)
        {
            return genericResponse;
        }

        var frontendBaseUrl = (_configuration["Frontend:BaseUrl"] ?? "http://localhost:3000").TrimEnd('/');
        var resetLink = $"{frontendBaseUrl}/reset-password?token={Uri.EscapeDataString(plainToken)}";

        var notification = new Notification
        {
            RecipientUserId = user.Id,
            Channel = NotificationChannel.Email,
            TemplateKey = "PasswordReset",
            Subject = "Reset your SAFEWAY password",
            Body =
                "We received a request to reset your SAFEWAY password.\n\n" +
                $"Use this link to choose a new password: {resetLink}\n\n" +
                "This link expires in 30 minutes and can be used only once. " +
                "If you did not request a password reset, you can ignore this email.",
            Status = NotificationStatus.Pending,
            User = user
        };

        try
        {
            await _notificationSender.SendAsync(notification, cancellationToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger?.LogWarning(
                "Password reset email delivery failed for user {UserId}: {ErrorType}",
                user.Id,
                ex.GetType().Name);

            await _auditLogger.LogAsync(
                user.Id,
                AuditActions.PasswordResetRequested,
                "identity.User",
                user.Id.ToString(),
                new { outcome = "DeliveryFailed" },
                cancellationToken);
        }

        return genericResponse;
    }

    public async Task ResetPasswordAsync(
        ResetPasswordRequestDto request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        var token = (request.Token ?? string.Empty).Trim();
        var newPassword = request.NewPassword ?? string.Empty;
        var confirmPassword = request.ConfirmPassword ?? string.Empty;

        var errors = new Dictionary<string, string[]>();
        if (token.Length == 0)
        {
            errors[nameof(request.Token)] = ["A reset token is required."];
        }

        if (newPassword.Length < 8 || newPassword.Length > 128)
        {
            errors[nameof(request.NewPassword)] = ["Password must be between 8 and 128 characters."];
        }

        if (!string.Equals(newPassword, confirmPassword, StringComparison.Ordinal))
        {
            errors[nameof(request.ConfirmPassword)] = ["Passwords do not match."];
        }

        if (errors.Count > 0)
        {
            throw new ValidationException("Password reset details are invalid.", errors);
        }

        var tokenHash = HashRefreshToken(token);
        var now = _dateTimeService.UtcNow;
        var storedToken = await _db.PasswordResetTokens
            .Include(reset => reset.User)
            .SingleOrDefaultAsync(reset => reset.TokenHash == tokenHash, cancellationToken);

        if (storedToken is null ||
            storedToken.UsedAt is not null ||
            storedToken.ExpiresAt <= now ||
            storedToken.User.Status != UserStatus.Active)
        {
            await _auditLogger.LogAsync(
                storedToken?.UserId,
                AuditActions.PasswordResetCompleted,
                "identity.PasswordResetToken",
                storedToken?.Id.ToString(),
                new { outcome = "InvalidOrExpired" },
                cancellationToken);

            throw new ValidationException(
                "This password reset link is invalid or has expired.",
                new Dictionary<string, string[]>
                {
                    [nameof(request.Token)] = ["This password reset link is invalid or has expired."]
                });
        }

        var user = storedToken.User;
        user.PasswordHash = _passwordHashing.HashPassword(user, newPassword);
        user.UpdatedAt = now;

        storedToken.UsedAt = now;
        storedToken.UpdatedAt = now;

        var otherTokens = await _db.PasswordResetTokens
            .Where(reset => reset.UserId == user.Id && reset.Id != storedToken.Id && reset.UsedAt == null)
            .ToListAsync(cancellationToken);
        foreach (var other in otherTokens)
        {
            other.UsedAt = now;
            other.UpdatedAt = now;
        }

        var liveRefreshTokens = await _db.RefreshTokens
            .Where(refresh => refresh.UserId == user.Id && !refresh.IsRevoked)
            .ToListAsync(cancellationToken);
        foreach (var refresh in liveRefreshTokens)
        {
            refresh.IsRevoked = true;
            refresh.UpdatedAt = now;
        }

        await _db.SaveChangesAsync(cancellationToken);

        await _auditLogger.LogAsync(
            user.Id,
            AuditActions.PasswordResetCompleted,
            "identity.User",
            user.Id.ToString(),
            new { outcome = "Success" },
            cancellationToken);
    }

    public async Task<VerifyEmailResponseDto> VerifyEmailAsync(
        VerifyEmailRequestDto request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        var token = (request.Token ?? string.Empty).Trim();
        if (token.Length == 0)
        {
            throw new ValidationException(
                "A verification token is required.",
                new Dictionary<string, string[]>
                {
                    [nameof(request.Token)] = ["A verification token is required."]
                });
        }

        var tokenHash = HashRefreshToken(token);
        var now = _dateTimeService.UtcNow;
        var storedToken = await _db.EmailVerificationTokens
            .Include(candidate => candidate.User)
            .SingleOrDefaultAsync(candidate => candidate.TokenHash == tokenHash, cancellationToken);

        if (storedToken is null ||
            storedToken.UsedAt is not null ||
            storedToken.ExpiresAt <= now ||
            storedToken.User.Status != UserStatus.Active)
        {
            await _auditLogger.LogAsync(
                storedToken?.UserId,
                AuditActions.EmailVerified,
                "identity.EmailVerificationToken",
                storedToken?.Id.ToString(),
                new { outcome = "InvalidOrExpired" },
                cancellationToken);

            throw new ValidationException(
                "This email verification link is invalid or has expired.",
                new Dictionary<string, string[]>
                {
                    [nameof(request.Token)] = ["This email verification link is invalid or has expired."]
                });
        }

        var user = storedToken.User;
        user.IsEmailVerified = true;
        user.UpdatedAt = now;

        storedToken.UsedAt = now;
        storedToken.UpdatedAt = now;

        var otherTokens = await _db.EmailVerificationTokens
            .Where(other => other.UserId == user.Id && other.Id != storedToken.Id && other.UsedAt == null)
            .ToListAsync(cancellationToken);
        foreach (var other in otherTokens)
        {
            other.UsedAt = now;
            other.UpdatedAt = now;
        }

        await _db.SaveChangesAsync(cancellationToken);

        await _auditLogger.LogAsync(
            user.Id,
            AuditActions.EmailVerified,
            "identity.User",
            user.Id.ToString(),
            new { outcome = "Verified" },
            cancellationToken);

        return new VerifyEmailResponseDto
        {
            Verified = true,
            Message = "Your email address has been verified."
        };
    }

    public async Task<ResendVerificationResponseDto> ResendVerificationEmailAsync(
        ResendVerificationRequestDto request,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(request);

        var email = NormalizeEmail(request.Email);
        if (!IsValidEmail(email))
        {
            throw new ValidationException(
                "A valid email address is required.",
                new Dictionary<string, string[]>
                {
                    [nameof(request.Email)] = ["A valid email address is required."]
                });
        }

        var emailDeliveryConfigured = !string.IsNullOrWhiteSpace(_smtpOptions.Host);
        var genericResponse = new ResendVerificationResponseDto
        {
            EmailDeliveryConfigured = emailDeliveryConfigured,
            Message = emailDeliveryConfigured
                ? "If an unverified account with that email address exists, a verification email has been sent."
                : "Email delivery is not configured for this environment. Verification email could not be sent."
        };

        var emailHash = _emailProtection.HashEmail(email);
        var user = await _db.Users
            .SingleOrDefaultAsync(candidate => candidate.EmailHash == emailHash, cancellationToken);

        if (user is null || user.Status != UserStatus.Active || user.IsEmailVerified)
        {
            await _auditLogger.LogAsync(
                user?.Id,
                AuditActions.EmailVerificationRequested,
                "identity.User",
                user?.Id.ToString(),
                new
                {
                    outcome = user is null
                        ? "UnknownEmail"
                        : user.IsEmailVerified
                            ? "AlreadyVerified"
                            : "InactiveAccount"
                },
                cancellationToken);

            return genericResponse;
        }

        await IssueAndSendEmailVerificationAsync(user, isRegistration: false, cancellationToken);
        return genericResponse;
    }

    private async Task IssueAndSendEmailVerificationAsync(
        User user,
        bool isRegistration,
        CancellationToken cancellationToken)
    {
        var now = _dateTimeService.UtcNow;
        var activeTokens = await _db.EmailVerificationTokens
            .Where(token => token.UserId == user.Id && token.UsedAt == null && token.ExpiresAt > now)
            .ToListAsync(cancellationToken);

        foreach (var activeToken in activeTokens)
        {
            activeToken.UsedAt = now;
            activeToken.UpdatedAt = now;
        }

        var plainToken = CreateSecureToken();
        var verificationToken = new EmailVerificationToken
        {
            UserId = user.Id,
            TokenHash = HashRefreshToken(plainToken),
            ExpiresAt = now.AddHours(24),
            CreatedAt = now
        };

        _db.EmailVerificationTokens.Add(verificationToken);
        await _db.SaveChangesAsync(cancellationToken);

        var emailDeliveryConfigured = !string.IsNullOrWhiteSpace(_smtpOptions.Host);

        await _auditLogger.LogAsync(
            user.Id,
            AuditActions.EmailVerificationRequested,
            "identity.User",
            user.Id.ToString(),
            new
            {
                outcome = emailDeliveryConfigured ? "Issued" : "IssuedWithoutEmailDelivery",
                trigger = isRegistration ? "Registration" : "Resend"
            },
            cancellationToken);

        if (!emailDeliveryConfigured)
        {
            return;
        }

        var frontendBaseUrl = (_configuration["Frontend:BaseUrl"] ?? "http://localhost:3000").TrimEnd('/');
        var verifyLink = $"{frontendBaseUrl}/verify-email?token={Uri.EscapeDataString(plainToken)}";
        var displayName = $"{user.FirstName} {user.LastName}".Trim();
        var greeting = string.IsNullOrWhiteSpace(displayName) ? "Hello," : $"Hello {displayName},";

        var notification = new Notification
        {
            RecipientUserId = user.Id,
            Channel = NotificationChannel.Email,
            TemplateKey = isRegistration ? "Account.WelcomeVerification" : "Account.EmailVerification",
            Subject = isRegistration
                ? "Welcome to SAFEWAY â€” Verify your email address"
                : "Verify your SAFEWAY email address",
            Body =
                $"{greeting}\n\n" +
                (isRegistration
                    ? "Thank you for registering with SAFEWAY.\n\n"
                    : "Please verify your email address for your SAFEWAY account.\n\n") +
                $"Use this link to verify your email address: {verifyLink}\n\n" +
                "This link expires in 24 hours and can be used only once. " +
                "If you did not create this account, you can ignore this email.",
            Status = NotificationStatus.Pending,
            User = user
        };

        try
        {
            await _notificationSender.SendAsync(notification, cancellationToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
           _logger?.LogWarning(
    ex,
    "Email verification delivery failed for user {UserId}: {ErrorType}",
    user.Id,
    ex.GetType().Name);

            await _auditLogger.LogAsync(
                user.Id,
                AuditActions.EmailVerificationRequested,
                "identity.User",
                user.Id.ToString(),
                new { outcome = "DeliveryFailed", trigger = isRegistration ? "Registration" : "Resend" },
                cancellationToken);
        }
    }

    private static string CreateSecureToken()
    {
        var bytes = RandomNumberGenerator.GetBytes(32);
        return Convert.ToBase64String(bytes)
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');
    }

    private async Task<AuthResponseDto> IssueTokensAsync(
        User user,
        string email,
        CancellationToken cancellationToken)
    {
        var refreshToken = CreateRefreshToken(
            user.Id,
            _dateTimeService.UtcNow,
            out var plainToken);

        _db.RefreshTokens.Add(refreshToken);
        await _db.SaveChangesAsync(cancellationToken);

        return BuildAuthResponse(user, email, plainToken);
    }

    private AuthResponseDto BuildAuthResponse(
        User user,
        string email,
        string refreshToken)
    {
        var roles = GetRoleNames(user);
        var (accessToken, expiresAt) = _jwtTokenService.GenerateAccessToken(
            user.Id,
            email,
            roles,
            user.OrganisationId);

        return new AuthResponseDto
        {
            AccessToken = accessToken,
            RefreshToken = refreshToken,
            AccessTokenExpiresAt = expiresAt,
            UserId = user.Id,
            FullName = $"{user.FirstName} {user.LastName}".Trim(),
            Email = email,
            Roles = roles
        };
    }

    private async Task<User?> LoadUserAsync(
        Func<IQueryable<User>, IQueryable<User>> filter,
        CancellationToken cancellationToken)
    {
        var query = _db.Users
            .AsNoTracking()
            .Include(user => user.UserRoles)
                .ThenInclude(userRole => userRole.Role);

        return await filter(query).SingleOrDefaultAsync(cancellationToken);
    }

    private RefreshToken CreateRefreshToken(
        Guid userId,
        DateTime now,
        out string plainToken)
    {
        var bytes = RandomNumberGenerator.GetBytes(32);
        plainToken = Convert.ToBase64String(bytes)
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');

        var expirationDays = _configuration
            .GetSection("Jwt")
            .GetValue<int?>("RefreshTokenExpirationDays") ?? 7;

        return new RefreshToken
        {
            UserId = userId,
            TokenHash = HashRefreshToken(plainToken),
            ExpiresAt = now.AddDays(expirationDays),
            IsRevoked = false,
            CreatedAt = now
        };
    }

    private static string HashRefreshToken(string token)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(token));
        return Convert.ToHexString(bytes);
    }

    private string DecryptEmail(string? encryptedEmail)
    {
        if (string.IsNullOrWhiteSpace(encryptedEmail))
        {
            return string.Empty;
        }

        try
        {
            return _emailProtection.DecryptEmail(encryptedEmail);
        }
        catch (CryptographicException)
        {
            return string.Empty;
        }
        catch (FormatException)
        {
            return string.Empty;
        }
    }

    private static string? NormalizeAccountPurpose(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        return value.Trim().ToLowerInvariant() switch
        {
            "citizen" or "request-assistance" or "requestassistance" => RoleNames.Citizen,
            "volunteer" or "offer-help" or "offerhelp" => RoleNames.Volunteer,
            "donor" or "support-relief" or "supportrelief" or "support-relief-efforts" => RoleNames.Donor,
            _ => value.Trim()
        };
    }

    private static bool IsAllowedPublicPurpose(string purpose) =>
        RoleNames.PublicSelfRegistrationRoles.Contains(purpose, StringComparer.Ordinal);

    private static IReadOnlyCollection<string> ResolvePublicRegistrationRoles(string? purpose)
    {
        // Citizen remains the baseline public account role so existing case,
        // notification, household and public-assistance workflows keep working.
        var roles = new List<string> { RoleNames.Citizen };
        if (purpose is RoleNames.Volunteer or RoleNames.Donor && !roles.Contains(purpose))
        {
            roles.Add(purpose);
        }

        return roles;
    }

    private async Task EnsureDonorProfileAsync(
        User user,
        string email,
        CancellationToken cancellationToken)
    {
        var exists = await _db.Donors
            .AnyAsync(donor => donor.UserId == user.Id, cancellationToken);

        if (exists)
        {
            return;
        }

        _db.Donors.Add(new Donor
        {
            Id = Guid.NewGuid(),
            Name = $"{user.FirstName} {user.LastName}".Trim(),
            DonorType = DonorType.Individual,
            ContactEmail = email,
            IsAnonymous = false,
            IsActive = true,
            UserId = user.Id,
            CreatedByUserId = user.Id,
            CreatedAt = _dateTimeService.UtcNow
        });

        await _db.SaveChangesAsync(cancellationToken);
    }

    private static IReadOnlyCollection<string> GetRoleNames(User user) =>
        user.UserRoles
            .Where(userRole => userRole.Role is not null &&
                               !string.IsNullOrWhiteSpace(userRole.Role.Name))
            .Select(userRole => userRole.Role.Name)
            .Distinct(StringComparer.Ordinal)
            .ToArray();

    private static (string FirstName, string LastName) SplitName(string fullName)
    {
        var parts = fullName.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

        if (parts.Length == 0)
        {
            return (string.Empty, string.Empty);
        }

        return parts.Length == 1
            ? (parts[0], string.Empty)
            : (parts[0], string.Join(' ', parts.Skip(1)));
    }

    private static string NormalizeEmail(string? email) =>
        (email ?? string.Empty).Trim().ToLowerInvariant();

    private static bool IsValidEmail(string email)
    {
        if (email.Length is < 3 or > 254)
        {
            return false;
        }

        var atIndex = email.IndexOf('@');
        if (atIndex <= 0 || atIndex != email.LastIndexOf('@') || atIndex == email.Length - 1)
        {
            return false;
        }

        return email.IndexOf('.', atIndex + 1) >= 0;
    }

    private static string? NormalizePhoneNumber(string? phoneNumber)
    {
        if (string.IsNullOrWhiteSpace(phoneNumber))
        {
            return null;
        }

        var digits = new StringBuilder(phoneNumber.Length);
        foreach (var ch in phoneNumber.Trim())
        {
            if (char.IsDigit(ch))
            {
                digits.Append(ch);
                continue;
            }

            if (ch is ' ' or '-' or '(' or ')' or '+')
            {
                continue;
            }

            return null;
        }

        var raw = digits.ToString();
        var trimmed = phoneNumber.Trim();
        if (raw.Length == 10 && raw.StartsWith("07", StringComparison.Ordinal))
        {
            return "+94" + raw[1..];
        }

        if (raw.Length == 11 && raw.StartsWith("947", StringComparison.Ordinal))
        {
            return "+94" + raw[2..];
        }

        return null;
    }
}


