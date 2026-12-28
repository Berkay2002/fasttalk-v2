FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG SITE
RUN test "$SITE" = dispatch -o "$SITE" = studio && VITE_SITE=$SITE npm run build
FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
