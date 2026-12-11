# 玩家头像

Wargaming 官方 API 不提供玩家头像，卡片右上角的头像靠这个目录里的文件：

    app/public/avatar/<account_id>.png    (也支持 .jpg / .jpeg / .webp)

- 建议正方形、不小于 180×180，卡片会裁成圆形并加渐变圆环。
- 找不到文件时自动退回舰影徽章，所以这个目录可以是空的。
- 部署流水线对 pp/public/avatar/ 做了 rsync 排除，服务器上直接放图不会被覆盖。