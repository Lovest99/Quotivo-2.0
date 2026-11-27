# Quotivo - Hostinger Deployment & Configuration Guide

This guide contains the exact environment configuration and setup steps to deploy Quotivo to Hostinger.

---

## 1. Environment Variables for Hostinger (`.env`)

When deploying to Hostinger (VPS or Node.js Web Hosting), create a `.env` file in your project root with the following:

```ini
# Server Port & Mode
PORT=3000
NODE_ENV=production
APP_URL=https://yourdomain.com

# Gemini AI API Key
GEMINI_API_KEY=your_gemini_api_key_here

# Database Configuration (Choose Option A or Option B)
# Option A: Standard PostgreSQL URL (Hostinger VPS local Postgres, Supabase, Neon)
DATABASE_URL=postgresql://quotivo_user:your_password@localhost:5432/quotivo_db

# Option B: Individual PostgreSQL parameters
# SQL_HOST=127.0.0.1
# SQL_USER=quotivo_user
# SQL_PASSWORD=your_password
# SQL_DB_NAME=quotivo_db

# n8n Automation Engine Webhooks (Secured server-side)
N8N_CREATE_DRAFT_WEBHOOK=https://your-n8n-instance.app.n8n.cloud/webhook/quotivo/quote-request
N8N_APPROVE_WEBHOOK=https://your-n8n-instance.app.n8n.cloud/webhook/quotivo/quote-approve
N8N_API_KEY=your_n8n_api_key_here

# Optional Direct Email Fallback (Resend)
RESEND_API_KEY=re_your_resend_api_key_here
EMAIL_FROM=Quotivo <billing@yourdomain.com>
```

---

## 2. Quick Deployment on Hostinger VPS (Ubuntu 22.04 / 24.04)

### Step 1: Install Node.js (v20 LTS), Git & PM2
```bash
sudo apt update && sudo apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs git postgresql postgresql-contrib nginx
sudo npm install -g pm2
```

### Step 2: Set Up PostgreSQL on VPS (or use external PostgreSQL)
```bash
sudo -u postgres psql -c "CREATE USER quotivo_user WITH PASSWORD 'your_secure_password';"
sudo -u postgres psql -c "CREATE DATABASE quotivo_db OWNER quotivo_user;"
sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE quotivo_db TO quotivo_user;"
```

### Step 3: Clone, Install & Build
```bash
cd /var/www
git clone <your-repo-url> quotivo
cd quotivo

# Install packages
npm install

# Create .env with the variables above
nano .env

# Build the frontend SPA
npm run build
```

### Step 4: Run with PM2 (Continuous Background Service)
```bash
pm2 start "npx tsx server.ts" --name quotivo
pm2 save
pm2 startup
```

### Step 5: Route Domain to App via Nginx Reverse Proxy
Create `/etc/nginx/sites-available/quotivo`:
```nginx
server {
    server_name yourdomain.com www.yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        client_max_body_size 15M;
    }
}
```

Enable configuration and add free SSL certificate:
```bash
sudo ln -s /etc/nginx/sites-available/quotivo /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com
```
