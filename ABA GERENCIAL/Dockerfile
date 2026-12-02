# Build stage (Painel Gerencial - LC PETRO)
FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY . .

# Variáveis em tempo de build do Vite (com padrão apontando para o Coolify do LC PETRO)
ARG VITE_SUPABASE_URL=https://dashboard-subapase.lcpetro.io
ARG VITE_SUPABASE_ANON_KEY=eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJzdXBhYmFzZSIsImlhdCI6MTc5NDA5NDUwMCwiZXhwIjo0OTQ5NzY4MTAwLCJyb2xlIjoiYW5vbiJ9.9Wc-sv33y1EG_2HYsr-HelAyfbpIqyve4lfx82PjvVQ
ARG VITE_URL_GRAFICOS=https://dashboard-back.lcpetro.io
ARG VITE_URL_DASHBOARD=https://dashboard.lcpetro.io

ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY \
    VITE_URL_GRAFICOS=$VITE_URL_GRAFICOS \
    VITE_URL_DASHBOARD=$VITE_URL_DASHBOARD

# Só o Vite: o tsc -b passa de 512 MB e estourava a memória do servidor (a checagem de tipos roda antes do push)
RUN npm run build:servidor

# Production stage (Nginx com suporte a rotas SPA do React Router)
FROM nginx:alpine

RUN printf 'server {\n\
    listen 80;\n\
    server_name _;\n\
    root /usr/share/nginx/html;\n\
    index index.html;\n\
    gzip on;\n\
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml application/xml+rss text/javascript image/svg+xml;\n\
    # index.html sempre revalida: cada deploy aparece sem precisar limpar o cache\n\
    location / {\n\
        add_header Cache-Control "no-cache, must-revalidate" always;\n\
        add_header X-Frame-Options "SAMEORIGIN" always;\n\
        add_header X-Content-Type-Options "nosniff" always;\n\
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;\n\
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;\n\
        try_files $uri $uri/ /index.html;\n\
    }\n\
    # arquivos do build têm hash no nome: podem ficar em cache por 1 ano\n\
    location /assets/ {\n\
        add_header Cache-Control "public, max-age=31536000, immutable" always;\n\
        add_header X-Content-Type-Options "nosniff" always;\n\
        try_files $uri =404;\n\
    }\n\
}\n' > /etc/nginx/conf.d/default.conf

COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1

CMD ["nginx", "-g", "daemon off;"]

