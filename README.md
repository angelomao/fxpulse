# FX Pulse — Multi-Currency Exchange Rate Monitor

A lightweight, cloud-native multi-currency exchange rate monitoring dashboard built with Python 3 (`http.server`) and vanilla HTML/CSS/JavaScript, deployed on **AWS ECS Fargate** behind **Amazon CloudFront** and **AWS WAFv2**, provisioned with **HCP Terraform**, and deployed via **GitHub Actions (OIDC)**.

> **Note on Live Demo:** A live hosted demo is intentionally not kept running to avoid ongoing AWS infrastructure charges (see the cost breakdown below). You can run FX Pulse locally in seconds (`py server.py`) or spin up the full AWS stack anytime using the Terraform IaC in [infra/terraform/](infra/terraform/README.md).

## AWS Cloud Architecture

![FX Pulse AWS Architecture](docs/aws-architecture.svg)

### Architecture Highlights
- **Edge & Security**: **Amazon CloudFront** terminates TLS (`redirect-to-https`), caches static assets (`Managed-CachingOptimized`), and bypasses caching for `/api/*` (`Managed-CachingDisabled`), protected by an **AWS WAFv2** Web ACL (`CLOUDFRONT` scope in `us-east-1`) with per-IP rate limiting (`1000` req / 5 min) and AWS Managed Rule groups (`CommonRuleSet`, `KnownBadInputsRuleSet`, `AmazonIpReputationList`).
- **Networking & Compute**: Multi-AZ VPC (`10.20.0.0/16`) with an **Application Load Balancer** in public subnets (Security Group restricted to the AWS-managed `com.amazonaws.global.cloudfront.origin-facing` prefix list) forwarding to **AWS Fargate** tasks (`0.25 vCPU / 512 MiB`, port `8080`, `2–6` auto-scaling tasks) in private subnets with outbound egress via **NAT Gateway**.
- **Registry, Secrets & Observability**: Immutable scanned images in **Amazon ECR**, optional `EXCHANGE_RATE_API_KEY` injection via **AWS Secrets Manager**, and JSON container logs + ALB 5xx/health alarms in **Amazon CloudWatch**.
- **IaC & CI/CD**: Provisioned via [infra/terraform/](infra/terraform/README.md) in **HCP Terraform** (`fxpulse-prod`) and deployed via [deploy-ecs.yml](.github/workflows/deploy-ecs.yml) using short-lived **AWS IAM OIDC** federation.

### Estimated AWS Running Cost (`us-east-1`)

Estimates below assume `us-east-1` on-demand pricing, 730 hours/month (168 hrs/week, 8,760 hrs/year), and low-to-moderate demo traffic within CloudFront's Always Free tier (`1 TB` egress & `10M` requests/month).

#### Production Configuration (`use_private_subnets = true`, `min_capacity = 2`, CloudFront + WAFv2)

| Component | Weekly | Monthly | Yearly | Notes |
| --- | --- | --- | --- | --- |
| **NAT Gateway + 1 Elastic IP** | ~$8.40 | ~$36.50 | ~$438 | `$0.045/hr` NAT + `$0.005/hr` public IPv4 + minimal egress |
| **Application Load Balancer** | ~$5.93 | ~$25.70 | ~$308 | `$0.0225/hr` + 2 AZ public IPv4s (`$7.30/mo`) + low LCU |
| **ECS Fargate (`2` × `0.25 vCPU` / `512 MiB`)** | ~$4.15 | ~$18.02 | ~$216 | `$0.04048/vCPU-hr` + `$0.004445/GB-hr` |
| **AWS WAFv2 (`1` Web ACL + `4` rules)** | ~$2.10 | ~$9.10 | ~$109 | `$5/mo` ACL + `4 × $1/mo` rules (AWS managed rules are free) |
| **Amazon CloudFront** | $0.00 | $0.00 | $0 | Covered by AWS Always Free tier for demo traffic |
| **Secrets Manager, CloudWatch & ECR** | ~$0.81 | ~$3.50 | ~$42 | `$0.40` secret + `$0.20` alarms + Container Insights / logs / ECR |
| **Total (Production)** | **~$21.40 / wk** | **~$92.80 / mo** | **~$1,114 / yr** | Range: **~$85–$95 / mo** depending on LCU & metrics |

#### Cost Optimization Comparison

| Mode | Weekly | Monthly | Yearly | Trade-off |
| --- | --- | --- | --- | --- |
| **Production (`use_private_subnets=true`, `min_capacity=2`)** | ~$21.40 | ~$92.80 | ~$1,114 | Multi-AZ HA + private Fargate tasks |
| **Low-Cost (`use_private_subnets=false`, `min_capacity=1`)** | ~$11.50 | ~$50.00 | ~$600 | Removes NAT Gateway (`-$36.50/mo`) & 1 task (`-$9/mo`)* |
| **Low-Cost + `FARGATE_SPOT`** | ~$10.00 | ~$43.65 | ~$524 | ~70% discount on Fargate compute; may see rare Spot interruptions |
| **Destroyed (`terraform destroy`)** | ~$0.00 | ~$0.00 | ~$0 | Best way to pause completely; re-apply anytime via Terraform |

> \* **Note on scaling ECS to `0` tasks**: Setting `desired_count = 0` only saves Fargate compute (~$18/mo) while leaving the NAT Gateway and ALB running (~$62/mo) and causing CloudFront to return **HTTP 503** (ECS Fargate does not auto-wake from 0 on incoming requests). To pause costs completely, destroy the workspace in HCP Terraform; to reduce costs while staying online, set `use_private_subnets = false` and `min_capacity = 1`.

## Features
- **Live Market Feed**: Fetches live FX rates from `open.er-api.com` (or `v6.exchangerate-api.com` when `EXCHANGE_RATE_API_KEY` is configured) and historical ECB series from `api.frankfurter.dev`, with TTL caching and graceful offline fallback.
- **Watchlist Monitor**: Pinned currency cards showing spot rates, converted amounts, 24h percentage changes, and 7-day sparklines.
- **Interactive Historical Chart**: SVG line/area chart (`7D`, `1M`, `3M`, `1Y`) with period high/low/average stats and interactive hover tooltips.
- **Per-Visitor Rate Alerts & Watchlist**: Watchlists and threshold alerts persist in browser `localStorage` so stateless cloud deployments isolate each user without requiring a database.
- **24-Currency Table & Cross-Rate Matrix**: Searchable, region-filterable full currency table plus a 10×10 cross-rate matrix.
- **Cloud-Ready Hardening**: Configurable `HOST`/`PORT`, graceful `SIGINT`/`SIGTERM` shutdown, structured JSON logging (`LOG_FORMAT=json`), security headers (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`), static asset caching, and per-IP API rate limiting (`RATE_LIMIT_PER_MIN`).

## Running Locally

```powershell
py server.py
```

Then open [http://127.0.0.1:8765](http://127.0.0.1:8765) in your browser.

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address (`0.0.0.0` in Docker / cloud containers) |
| `PORT` | `8765` | Listening port (`8080` in Docker) |
| `LOG_FORMAT` | `text` | `text` or `json` structured logs to `stdout` |
| `DATA_DIR` | `./data` | Directory for optional server-side JSON state |
| `FX_CACHE_TTL` | `30` | Live rates cache TTL in seconds |
| `FX_HISTORY_CACHE_TTL` | `300` | Historical chart cache TTL in seconds |
| `RATE_LIMIT_PER_MIN` | `120` | Max `/api/*` requests per minute per client IP (`0` disables) |
| `EXCHANGE_RATE_API_KEY` | *(unset)* | Optional ExchangeRate-API key injected from cloud secrets |

## Deploying with Docker & Terraform

Build and run locally with Docker:

```bash
docker build -t fxpulse .
docker run -p 8080:8080 fxpulse
```

For full AWS ECS Fargate + CloudFront + WAFv2 provisioning via Terraform, see [infra/terraform/README.md](infra/terraform/README.md).

## Running Tests

```powershell
py -m unittest -v test_server.py
```
