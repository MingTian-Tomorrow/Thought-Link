# 思维链接 · 联想游戏

一个支持 **2–6 人实时同玩** 的联想游戏网站。每一轮所有人同时写下一个词，并可以额外留下自己的思路留言；全部提交后一起揭晓。当大家写下相同的词时，达成「思维链接」。

界面采用极简扁平的另类漫画插画风格：均匀的手绘黑线、扁平色块、硬边阴影、网点纸背景；所有元素简化为圆形、方形、三角形等基本形状，比例略显生硬。

## 功能

- 进入时设置用户名，浏览器本地记住；刷新页面自动回到原房间
- 创建房间或凭 6 位房间号 / 邀请链接加入
- 支持 2–6 人，可设置达成条件：全员同词（默认）或任意两人同词
- 每轮提交词语 + 思路留言，提交后封存；全部到齐后立刻揭晓并自动进入下一轮，无需按钮
- 揭晓记录按倒序排列（最新一轮在最上方并带光效），匹配成功的词与留言会高亮标记
- 达成链接后进入总结页，一页回顾全程所有的词与思路
- 房主可开始 / 重开一局 / 移除掉线玩家
- 断线重连：网络波动或刷新后凭本地身份自动恢复

## 本地运行

需要 Node.js 18 或更高版本。

```bash
npm install
npm start
```

打开 http://localhost:3000 。开两个浏览器窗口（或一个隐私窗口）即可模拟双人游戏。

## 免费部署：GitHub + Render

1. 在 GitHub 新建一个仓库（例如 `thought-link`），把本项目文件推送上去：

   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git remote add origin https://github.com/你的用户名/thought-link.git
   git push -u origin main
   ```

2. 注册并登录 [Render](https://render.com)，点击 **New → Web Service**，连接刚才的 GitHub 仓库。
3. 配置：
   - **Runtime**：Node
   - **Build Command**：`npm install`
   - **Start Command**：`npm start`
   - **Plan**：Free
   - `PORT` 由 Render 自动注入，无需设置。
   - 可选环境变量 `CF_ANALYTICS_TOKEN`：用于浏览量统计，见下节。
4. 点击 **Create Web Service**，部署完成后会得到形如 `https://thought-link.onrender.com` 的网址。
5. 把网址（或带房间号的邀请链接）发给朋友即可一起玩。

### 浏览量统计（免费）

使用 Cloudflare Web Analytics：免费、不需要数据库、不使用 cookies，面板里可查看浏览量、访客数和来源。

1. 免费注册 [Cloudflare](https://dash.cloudflare.com/sign-up)，进入 **Web Analytics → Add a site**，填入你的 Render 网址（例如 `thought-link.onrender.com`）；即使域名不在 Cloudflare 也可以，按提示选择通过脚本嵌入的方式。
2. 复制生成的 token（形如 `0123456789abcdef...`）。
3. 在 Render 服务的 **Environment** 中添加环境变量：
   - Key：`CF_ANALYTICS_TOKEN`
   - Value：刚才复制的 token
4. Render 重新部署后，页面会自动加载统计脚本；打开 Cloudflare 面板即可看到浏览量。本地开发未设置该变量时不会统计，也不会报错。

### 关于数据库

**不需要数据库**。房间、回合和留言都保存在服务进程内存中，免费方案即可运行。

注意：Render 免费实例在闲置约 15 分钟后会休眠，休眠或重新部署时内存中的房间会清空；再次访问会有 30–60 秒的冷启动等待。对一局几分钟的游戏来说通常足够，如需长期保存历史记录，可以后续接入免费 Redis 或数据库服务。

## 技术栈

- 后端：Node.js + Express + Socket.IO（实时广播房间状态）
- 前端：原生 HTML / CSS / JavaScript，无构建步骤
- UI：极简扁平漫画插画（SVG 基本形状、均匀手绘线条、网点纸、硬边阴影）

## 项目结构

```
server.js          # 房间、回合、匹配判定、断线重连、统计脚本注入
public/index.html  # 大厅与房间页面
public/styles.css  # 扁平漫画插画风格样式
public/app.js      # 客户端交互与渲染
```
