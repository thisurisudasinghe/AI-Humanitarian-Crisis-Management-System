namespace Cms.Application.DTOs.Authentication;

public class VerifyEmailResponseDto
{
    public bool Verified { get; set; }

    public string Message { get; set; } = string.Empty;
}
