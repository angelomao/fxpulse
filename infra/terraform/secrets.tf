resource "aws_secretsmanager_secret" "fx_api_key" {
  name                    = "${var.project_name}/${var.environment}/exchange-rate-api-key"
  description             = "Optional ExchangeRate-API key for FX Pulse (empty string uses free fallback feeds)."
  recovery_window_in_days = var.environment == "prod" ? 30 : 0
}

# Ensures the secret has an initial non-empty version so ECS tasks start cleanly out of the box.
# Update the secret value out-of-band in AWS Secrets Manager; Terraform will not overwrite it.
resource "aws_secretsmanager_secret_version" "fx_api_key_initial" {
  secret_id     = aws_secretsmanager_secret.fx_api_key.id
  secret_string = "UNSET"

  lifecycle {
    ignore_changes = [secret_string]
  }
}
