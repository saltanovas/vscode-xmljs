.DEFAULT_GOAL := help
.PHONY: help install build test format grammar

help: ## Show the available commands
	@awk -F ':.*## ' '/^[a-z]+:.*## / { printf "make %-9s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

install: node_modules/.package-lock.json ## Build and install into VS Code
	npm run install:vscode
	@echo "Next: run 'Developer: Reload Window' in VS Code."

build: node_modules/.package-lock.json ## Build the .vsix into dist/ without installing
	npm run package

test: node_modules/.package-lock.json ## Run all tests
	npm test

format: node_modules/.package-lock.json ## Format all files with Prettier
	npx prettier --write .

grammar: ## Rewrite syntaxes/ after changing src/core/grammar.js
	npm run grammar

# Installs dependencies only when they have changed.
node_modules/.package-lock.json: package.json package-lock.json
	npm install
	@touch $@
