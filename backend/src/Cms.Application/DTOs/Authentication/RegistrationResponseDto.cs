namespace Cms.Application.DTOs.Authentication;

public class RegistrationResponseDto
{
    public string Message { get; set; } =
        "Registration successful. Please verify your email before logging in.";

    public bool EmailVerificationRequired { get; set; } = true;
}
