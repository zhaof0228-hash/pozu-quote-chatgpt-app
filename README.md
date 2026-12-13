# 朴拙Pozu全屋定制报价（ChatGPT App 演示）

用 OpenAI 官方 `chatgpt-apps` 技能搭的最小应用：MCP 服务器 + 单文件 Widget 界面。
在 ChatGPT 里输入柜类、尺寸（mm）、材质，返回投影/展开面积和报价明细。

> **价格为占位价演示，非门店正式价格。** 正式使用前改 `src/server.ts` 顶部的 `PRICES`。

## 本地运行

```bash
npm install
npm run dev        # http://localhost:8787/mcp
npm run check      # TypeScript 类型检查
```

## 在 ChatGPT 里测试

1. 本地启动后，用隧道暴露公网 HTTPS：`ngrok http 8787`
2. ChatGPT → 设置 → Apps & Connectors → 高级设置 → 开启开发者模式
3. 新建 App，填隧道地址 + `/mcp`（如 `https://xxxx.ngrok.app/mcp`）
4. 对话里说：「帮我算个衣柜报价，宽1800高2400深600，多层板」
5. 改了工具/界面后，在 ChatGPT 里刷新该 App 再测

## 算价规则（与店里报价表一致的简化版）

- 投影面积 = 宽 × 高（㎡）；展开面积 = 投影 × 3.8
- 柜门扇数按宽 450–500mm 分扇；铰链 = 扇数 × 6；反弹器/拉手 = 扇数 × 1
- 灯光米数 = 投影面积 × 1 米/㎡
- 单价全部在 `src/server.ts` 的 `PRICES` 里改

## 上线（以后）

部署到稳定的公网 HTTPS 服务器（不能用隧道上架），再走 ChatGPT 应用商店提交流程，
需要组织认证、隐私政策页、应用图标/截图等。
