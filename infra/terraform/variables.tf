variable "aws_region" {
  description = "AWS region to deploy FX Pulse resources into."
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Project slug used for naming and resource tagging."
  type        = string
  default     = "fxpulse"
}

variable "environment" {
  description = "Deployment environment name (dev, staging, prod)."
  type        = string
  default     = "prod"

  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "environment must be one of: dev, staging, prod."
  }
}

variable "vpc_cidr" {
  description = "CIDR block for the dedicated VPC."
  type        = string
  default     = "10.20.0.0/16"
}

variable "use_private_subnets" {
  description = "Run Fargate tasks in private subnets behind a NAT Gateway (true for prod, false for low-cost dev)."
  type        = bool
  default     = true
}

variable "single_nat_gateway" {
  description = "Use a single shared NAT Gateway instead of one per AZ to reduce cost."
  type        = bool
  default     = true
}

variable "image_tag" {
  description = "Container image tag in ECR (prefer immutable Git commit SHA in CI/CD)."
  type        = string
  default     = "latest"
}

variable "container_port" {
  description = "Port exposed by the FX Pulse container."
  type        = number
  default     = 8080
}

variable "task_cpu" {
  description = "Fargate task CPU units (256 = 0.25 vCPU)."
  type        = number
  default     = 256
}

variable "task_memory" {
  description = "Fargate task memory in MiB."
  type        = number
  default     = 512
}

variable "desired_count" {
  description = "Initial number of running ECS tasks."
  type        = number
  default     = 2
}

variable "min_capacity" {
  description = "Minimum ECS task count for auto scaling."
  type        = number
  default     = 2
}

variable "max_capacity" {
  description = "Maximum ECS task count for auto scaling."
  type        = number
  default     = 6
}

variable "log_retention_days" {
  description = "CloudWatch Logs retention period in days."
  type        = number
  default     = 14
}

variable "fx_cache_ttl" {
  description = "Live FX rate cache TTL in seconds."
  type        = number
  default     = 30
}

variable "rate_limit_per_min" {
  description = "Per-client-IP API rate limit per minute."
  type        = number
  default     = 120
}

variable "acm_certificate_arn" {
  description = "Optional ACM certificate ARN to enable HTTPS (:443) and HTTP->HTTPS redirect on the ALB."
  type        = string
  default     = ""
}

variable "alarm_sns_topic_arn" {
  description = "Optional SNS topic ARN for CloudWatch alarm notifications."
  type        = string
  default     = ""
}

variable "enable_cloudfront" {
  description = "Put an Amazon CloudFront HTTPS distribution in front of the ALB."
  type        = bool
  default     = true
}

variable "cloudfront_price_class" {
  description = "CloudFront price class (PriceClass_100, PriceClass_200, or PriceClass_All)."
  type        = string
  default     = "PriceClass_100"
}

variable "enable_waf" {
  description = "Attach an AWS WAFv2 Web ACL to the CloudFront distribution."
  type        = bool
  default     = true
}

variable "waf_rate_limit" {
  description = "Max requests per 5-minute window per client IP enforced by AWS WAFv2."
  type        = number
  default     = 1000

  validation {
    condition     = var.waf_rate_limit >= 100
    error_message = "waf_rate_limit must be at least 100 requests per 5-minute window."
  }
}

variable "ecr_force_delete" {
  description = "Allow Terraform destroy to delete the ECR repository even when it contains images."
  type        = bool
  default     = false
}
