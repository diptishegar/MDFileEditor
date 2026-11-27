WAILS := .tools/wails

.PHONY: dev build deps

frontend/node_modules/.package-lock.json: frontend/package.json frontend/package-lock.json
	cd frontend && npm ci

$(WAILS):
	mkdir -p .tools
	GOBIN="$(CURDIR)/.tools" go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1

deps: frontend/node_modules/.package-lock.json $(WAILS)

dev: deps
	"$(WAILS)" dev

build: deps
	"$(WAILS)" build -clean
