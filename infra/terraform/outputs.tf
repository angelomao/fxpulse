output "app_url" {
  description = "Public URL for the FX Pulse Application Load Balancer."
  value       = "${var.acm_certificate_arn != "" ? "https" : "http"}://${aws_lb.main.dns_name}"
}

output "alb_dns_name" {
  description = "DNS name of the Application Load Balancer."
  value       = aws_lb.main.dns_name
}

output "ecr_repository_url" {
  description = "Amazon ECR repository URL for pushing container images."
  value       = aws_ecr_repository.app.repository_url
}

output "ecs_cluster_name" {
  description = "ECS cluster name."
  value       = aws_ecs_cluster.main.name
}

output "ecs_service_name" {
  description = "ECS service name."
  value       = aws_ecs_service.app.name
}

output "ecs_task_family" {
  description = "ECS task definition family name."
  value       = aws_ecs_task_definition.app.family
}

output "secrets_manager_arn" {
  description = "ARN of the Secrets Manager secret for EXCHANGE_RATE_API_KEY."
  value       = aws_secretsmanager_secret.fx_api_key.arn
}

output "cloudwatch_log_group" {
  description = "CloudWatch Log Group name for container JSON logs."
  value       = aws_cloudwatch_log_group.app.name
}
