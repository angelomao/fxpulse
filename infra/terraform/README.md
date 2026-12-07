# FX Pulse — AWS ECS Fargate Terraform Infrastructure

Provision an Application Load Balancer, multi-AZ VPC, Amazon ECR repository, Secrets Manager secret, CloudWatch Logs/Alarms, and an auto-scaling ECS Fargate service for FX Pulse.

## Prerequisites
- [Terraform](https://developer.hashicorp.com/terraform/downloads) `>= 1.8.0`
- [AWS CLI](https://aws.amazon.com/cli/) authenticated to your target AWS account
- Docker (to build and push the initial container image to ECR)

## Deployment Steps

1. **Initialize Terraform**
   ```bash
   cd infra/terraform
   terraform init
   ```
   *(For team remote state, uncomment `backend "s3"` in `backend.tf`, copy `backend.hcl.example` to `backend.hcl`, and run `terraform init -backend-config=backend.hcl`.)*

2. **Create ECR first and push the initial Docker image**
   ```bash
   terraform apply -target=aws_ecr_repository.app -target=aws_ecr_lifecycle_policy.app

   ECR_URL=$(terraform output -raw ecr_repository_url)
   aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin "$ECR_URL"

   docker build -t "$ECR_URL:v1" ../..
   docker push "$ECR_URL:v1"
   ```

3. **Apply the full ECS Fargate stack**
   ```bash
   terraform apply -var="image_tag=v1"
   ```
   - For a low-cost dev environment without a NAT Gateway:
     ```bash
     terraform apply -var="environment=dev" -var="use_private_subnets=false" -var="desired_count=1" -var="min_capacity=1" -var="image_tag=v1"
     ```
   - To enable HTTPS (`:443`) + `:80 -> :443` redirect, pass `-var="acm_certificate_arn=arn:aws:acm:..."`.

4. **Check the live endpoint**
   ```bash
   terraform output -raw app_url
   ```
