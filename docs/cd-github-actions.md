# 用 GitHub Actions 部署（服务器不再访问 GitHub）

服务器在国内，`git pull` 连 github.com 时好时坏。改成一个方向：
**GitHub 主动把代码推给服务器**，服务器只管收文件、重启服务。

```
git push  →  GitHub Actions  →  ssh + rsync  →  /opt/wows-pr  →  systemctl restart
```

推一次、跑一分钟、线上就更新了；服务器全程不需要访问 GitHub。

---

## 0. 先决条件

- 服务器能 SSH 登录，且 `/opt/wows-pr` 归部署用户所有（我们用 `ubuntu`）
- 我们的镜像里已有 `deploy/wows-pr.service`；确认它已在跑：

```bash
systemctl is-active wows-pr
```

---

## 1. 生成部署专用密钥

在**你自己的电脑**上（不是服务器）生成，私钥只交给 GitHub：

```bash
ssh-keygen -t ed25519 -C "gh-actions-deploy" -f ~/.ssh/wows_deploy -N ""
```

得到两个文件：

- `~/.ssh/wows_deploy` —— **私钥**，填进 GitHub Secrets，绝不提交
- `~/.ssh/wows_deploy.pub` —— 公钥，装到服务器

---

## 2. 把公钥装到服务器

```bash
# 在本地把公钥传上去
ssh-copy-id -i ~/.ssh/wows_deploy.pub ubuntu@<服务器IP>
```

或者手动追加（更可控，可以加限制）：

```bash
# 在服务器上
echo 'ssh-ed25519 AAAA...gh-actions-deploy' >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

> 想再收紧一点，可以在 `authorized_keys` 那行前面加
> `command="/opt/wows-pr/deploy/deploy-guard.sh"`，但会挡住 rsync，一般不必要。
> 建议至少改成**只允许密钥登录**：`/etc/ssh/sshd_config` 里 `PasswordAuthentication no`。

---

## 3. 给部署用户免密重启的权限

Actions 要 `systemctl restart`，但不想给完整 sudo：

```bash
sudo tee /etc/sudoers.d/wows-deploy >/dev/null <<'EOF'
ubuntu ALL=(root) NOPASSWD: /bin/systemctl restart wows-pr, /bin/systemctl is-active wows-pr, /usr/bin/systemctl restart wows-pr, /usr/bin/systemctl is-active wows-pr
EOF
sudo chmod 440 /etc/sudoers.d/wows-deploy
sudo visudo -c
```

验证：

```bash
sudo -n systemctl is-active wows-pr     # 不应提示输密码
```

---

## 4. 取服务器的主机指纹（填 known_hosts）

在我们本机：

```bash
ssh-keyscan -p 22 <服务器IP> 2>/dev/null
```

输出形如 `1.2.3.4 ssh-ed25519 AAAAC3...`，整行复制，第 6 步用。

---

## 5. 在 GitHub 里加 Secrets

仓库 → **Settings → Secrets and variables → Actions → New repository secret**：

| 名称 | 值 | 说明 |
|---|---|---|
| `DEPLOY_HOST` | `1.2.3.4` | 服务器 IP |
| `DEPLOY_USER` | `ubuntu` | 部署用户 |
| `DEPLOY_PORT` | `22` | 可选，默认 22 |
| `DEPLOY_PATH` | `/opt/wows-pr` | 可选，默认就是它 |
| `DEPLOY_SSH_KEY` | 私钥全文 | `cat ~/.ssh/wows_deploy` 的完整内容，含首尾 `-----BEGIN/END-----` |
| `DEPLOY_KNOWN_HOSTS` | 第 4 步的整行 | 防止中间人 |

私钥粘贴时注意：**换行必须保留**，别被聊天软件转成一行。

---

## 6. 触发一次

```bash
git commit --allow-empty -m "chore: trigger deploy"
git push
```

仓库 → **Actions → deploy** 看日志，四个步骤依次绿了就成了：

```
Checkout → Prepare SSH → Sync files → Install deps and restart
health: 200
```

线上验证：

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://<服务器IP>:5173/api/meta
```

---

## 7. 日常怎么用

```bash
git add -A && git commit -m "feat: ..." && git push
```

- 约 40–60 秒后线上生效
- 失败会在 Actions 页面标红，**不会**把服务弄成半死状态（rsync 之后才重启）
- 想要手动回滚：`git revert` 再 push 一次即可

---

## 8. 这个流程刻意没做的事

| 没做 | 原因 |
|---|---|
| 服务器上再 `git pull` | 就是要摆脱服务器访问 GitHub |
| 部署 `node_modules` | 服务器本地 `npm install --omit=dev`，且只在 `package-lock.json` 变化时跑 |
| 自动跑测试 | 目前没有测试套件；有的话在 `Sync files` 前加一步 |
| 部署 `.env` | 密钥只存在服务器 `/etc/wows-pr.env`，不进仓库 |
| 自动建 systemd 单元 | 单元文件随仓库走，但首次安装要手动 `cp`（见 `docs/onebot-deploy.md`） |

---

## 9. 排错

| 现象 | 原因 / 处理 |
|---|---|
| `Permission denied (publickey)` | 公钥没进 `authorized_keys`，或用户不对 |
| `Host key verification failed` | `DEPLOY_KNOWN_HOSTS` 缺失或与服务器指纹不符 |
| `sudo: a password is required` | 第 3 步的 sudoers 没生效，`sudo visudo -c` 检查 |
| `rsync: connection unexpectedly closed` | 服务器 `/opt/wows-pr` 磁盘满，或 rsync 被 selinux/权限挡住 |
| 部署成功但页面没变 | 静态资源被浏览器/CF 缓存；`curl -I` 看 `cf-cache-status` |
| 每次都在跑 `npm install` | `.deploy-manifest.sha1` 被 rsync 删了；已在工作流里 exclude |

---

## 10. 安全清单

- [ ] 私钥只存在 GitHub Secrets，本地不提交
- [ ] 服务器 `PasswordAuthentication no`
- [ ] sudoers 只放行 `systemctl restart/is-active wows-pr`
- [ ] 部署用户不是 root
- [ ] 定期轮换密钥（换完更新 Secret 即可，无需改代码）
