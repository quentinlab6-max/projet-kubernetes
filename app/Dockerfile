# etape 1 : on installe les dependances a part
# version precise et jamais latest, comme ca le build donne toujours la meme image
FROM node:22-alpine AS deps

WORKDIR /app

COPY package.json package-lock.json ./

# npm ci installe pile ce qu'il y a dans le lockfile
# omit=dev enleve les dependances qui servent juste au developpement
RUN npm ci --omit=dev


# etape 2 : l'image finale
# on repart d'une image propre, le cache npm reste dans l'etape 1
FROM node:22-alpine

ENV NODE_ENV=production

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public

# on enleve npm, l'appli ne lance que node
# trivy trouvait 51 cve dans les dependances internes de npm, ca les fait toutes disparaitre
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# on tourne en utilisateur normal, pas en root
# 1000 c'est l'uid de l'utilisateur node fourni par l'image
# on met le numero et pas le nom, sinon kubernetes ne peut pas verifier que ce n'est pas root
USER 1000

EXPOSE 3000

CMD ["node", "src/server.js"]
