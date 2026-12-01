.PHONY: up down ps logs db-up db-down server-vet server-build server-run client-install client-typecheck client-build client-dev verify

up:
	docker compose up -d --build

down:
	docker compose down

ps:
	docker compose ps

logs:
	docker compose logs -f

db-up:
	docker compose up -d postgres

db-down:
	docker compose stop postgres

server-vet:
	go vet ./...

server-build:
	go build -o bin/api ./apps/server/cmd/api

server-run:
	go run ./apps/server/cmd/api

client-install:
	cd apps/client && npm install

client-typecheck:
	cd apps/client && npx tsc --noEmit

client-build:
	cd apps/client && npm run build

client-dev:
	cd apps/client && npm run dev

verify: server-vet server-build client-typecheck client-build
