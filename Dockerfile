FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src/ ./src/
COPY tests/ ./tests/
COPY sample_data/ ./sample_data/
EXPOSE 3000
CMD ["npm", "start"]
