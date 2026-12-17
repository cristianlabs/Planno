FROM node:22

WORKDIR /app
# /arquivos guarda os anexos. O volume criado nela herda o dono, e o app consegue escrever.
RUN mkdir /arquivos && chown node:node /app /arquivos
USER node

COPY --chown=node:node package*.json ./
RUN npm ci

COPY --chown=node:node . .
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3000

CMD ["sh", "-c", "npm run db:deploy && exec npm start"]
