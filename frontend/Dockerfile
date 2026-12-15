# FTB web app – build the Expo web version, then serve it with nginx
# Stage 1: build static web files
FROM node:22-bookworm-slim AS build

WORKDIR /app
# yarn-lockfile.txt is a committed copy of yarn.lock (the hosting platform's git sync skipped yarn.lock).
COPY package.json yarn-lockfile.txt* yarn.lock* ./
# Use the exact locked versions: prefer yarn.lock, else the committed copy, else resolve from package.json
RUN if [ ! -f yarn.lock ] && [ -f yarn-lockfile.txt ]; then cp yarn-lockfile.txt yarn.lock; fi; \
    if [ -f yarn.lock ]; then yarn install --frozen-lockfile --network-timeout 600000; \
    else yarn install --network-timeout 600000; fi

COPY . .

# Empty = the app calls /api on the same address it was loaded from (nginx below forwards it).
ARG EXPO_PUBLIC_BACKEND_URL=""
ENV EXPO_PUBLIC_BACKEND_URL=${EXPO_PUBLIC_BACKEND_URL}
RUN npx expo export --platform web --output-dir dist

# Stage 2: nginx serves the files and forwards /api to the backend container
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
