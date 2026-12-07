# FX Pulse — Multi-Currency Exchange Rate Monitor

A lightweight, cloud-native multi-currency exchange rate monitoring dashboard built with Python 3 (`http.server`) and vanilla HTML/CSS/JavaScript, deployed on **AWS ECS Fargate** behind **Amazon CloudFront** and **AWS WAFv2**, provisioned with **HCP Terraform**, and deployed via **GitHub Actions (OIDC)**.

**Live Deployment:** [https://d7yxrnurqrdjp.cloudfront.net/](https://d7yxrnurqrdjp.cloudfront.net/)

## AWS Cloud Architecture

![FX Pulse AWS Architecture](docs/aws-architecture.svg)

### Architecture Highlights
- **Edge & Security**: **Amazon CloudFront** terminates TLS (`redirect-to-https`), caches static assets (`Managed-CachingOptimized`), and bypasses caching for `/api/*` (`Managed-CachingDisabled`), protected by an **AWS WAFv2** Web ACL (`CLOUDFRONT` scope in `us-east-1`) with per-IP rate limiting (`1000` req / 5 min) and AWS Managed Rule groups (`CommonRuleSet`, `KnownBadInputsRuleSet`, `AmazonIpReputationList`).
- **Networking & Compute**: Multi-AZ VPC (`10.20.0.0/16`) with an **Application Load Balancer** in public subnets (Security Group restricted to the AWS-managed `com.amazonaws.global.cloudfront.origin-facing` prefix list) forwarding to **AWS Fargate** tasks (`0.25 vCPU / 512 MiB`, port `8080`, `2–6` auto-scaling tasks) in private subnets with outbound egress via **NAT Gateway**.
- **Registry, Secrets & Observability**: Immutable scanned images in **Amazon ECR**, optional `EXCHANGE_RATE_API_KEY` injection via **AWS Secrets Manager**, and JSON container logs + ALB 5xx/health alarms in **Amazon CloudWatch**.
- **IaC & CI/CD**: Provisioned via [infra/terraform/](infra/terraform/README.md) in **HCP Terraform** (`fxpulse-prod`) and deployed via [deploy-ecs.yml](.github/workflows/deploy-ecs.yml) using short-lived **AWS IAM OIDC** federation.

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
