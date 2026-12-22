FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir -p /datos && chown node /datos
USER node
ENV CARPETA_DATOS=/datos PORT=8080
EXPOSE 8080
CMD ["node", "servidor/index.js"]
