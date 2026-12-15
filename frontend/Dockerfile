# FTB web app – build the Expo web version, then serve it with nginx
# Stage 1: build static web files
FROM node:22-bookworm-slim AS build

WORKDIR /app
COPY package.json yarn.lock* ./
# Use the exact locked versions when yarn.lock is present; otherwise resolve from package.json
RUN if [ -f yarn.lock ]; then yarn install --frozen-lockfile --network-timeout 600000; \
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
