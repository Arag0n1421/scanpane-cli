FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY bin ./bin
COPY README.md LICENSE ./

RUN chmod +x ./bin/scanpane.mjs ./bin/scanpane-mcp.mjs

ENTRYPOINT ["node", "/app/bin/scanpane-mcp.mjs"]
