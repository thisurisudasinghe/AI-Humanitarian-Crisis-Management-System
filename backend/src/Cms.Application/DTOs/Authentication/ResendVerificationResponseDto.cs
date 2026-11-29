namespace Cms.Application.DTOs.Authentication;

public class ResendVerificationResponseDto
{
    public bool EmailDeliveryConfigured { get; set; }

    public string Message { get; set; } = string.Empty;
}
