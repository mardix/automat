.PHONY: setup build frontend-build serve serve-release frontend-dev \
        docker-build docker-up docker-down docker-logs

# Local setup
setup:
	@test -f .env || cp .env.example .env
	cd frontend && npm install
	@echo "✓ Setup complete. Run 'make serve' to start the server"

# Build
build:
	cargo build --all

frontend-build:
	cd frontend && npm run build

# Run
serve:
	cargo run --bin automat -- serve

serve-release:
	cargo run --release --bin automat -- serve

frontend-dev:
	cd frontend && npm run dev

# Docker
docker-build:
	docker compose -f docker-compose.yml -f docker-compose.build.yml build

docker-up:
	docker compose up -d

docker-down:
	docker compose down

docker-logs:
	docker compose logs -f
