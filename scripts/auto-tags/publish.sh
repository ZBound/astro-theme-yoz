#!/usr/bin/env bash
# 提交并推送 src/data/auto-tags.json，由 .github/workflows/auto-tags.yml 调用。
# 改动少直接推送；一次改动太多则推到单独的分支并开 PR，等人确认。
set -euo pipefail

FILE=src/data/auto-tags.json
BASE="${BASE_BRANCH:?}"
REVIEW=auto-tags-review
CHANGED="${CHANGED:?}"
MAX_DIRECT="${MAX_DIRECT:-10}"

git add -- "$FILE"
if git diff --cached --quiet; then
  echo '没有需要提交的改动'
  exit 0
fi

# Vercel 免费版部署私有仓库时只认项目所有者本人的提交，机器人署名会被拦下，所以用仓库所有者的身份提交
git config user.name "${OWNER:?}"
git config user.email "${OWNER_ID:?}+${OWNER}@users.noreply.github.com"
git commit --quiet -m "🏷️ chore(tags): 自动为 ${CHANGED} 篇文章选标签"

if [ "$CHANGED" -gt "$MAX_DIRECT" ]; then
  if git fetch --quiet --depth=1 origin "$REVIEW" 2>/dev/null && git diff --quiet FETCH_HEAD HEAD -- "$FILE"; then
    echo "分支 $REVIEW 上已有同样的结果，等待确认"
    exit 0
  fi
  git push --quiet --force origin "HEAD:refs/heads/$REVIEW"
  message="这次要改 ${CHANGED} 篇文章的标签，超过 ${MAX_DIRECT} 篇，已推到分支 ${REVIEW}，确认后合并即可"
  if [ -z "$(gh pr list --head "$REVIEW" --state open --json number --jq '.[].number')" ]; then
    gh pr create --base "$BASE" --head "$REVIEW" --title "自动标签：${CHANGED} 篇文章待确认" --body "$message。" ||
      echo '::warning::无法自动创建 PR，请到仓库页面手动创建，或在 Settings → Actions → General 允许 GitHub Actions 创建 PR'
  fi
  echo "::notice::$message"
  exit 0
fi

# 选标签期间你可能又推送了新文章：接在最新提交后面再试，绝不强制推送
for _ in 1 2 3; do
  if git push --quiet origin "HEAD:refs/heads/$BASE"; then
    echo "已推送 ${CHANGED} 篇文章的标签"
    exit 0
  fi
  git fetch --quiet origin "$BASE"
  if ! git rebase --quiet FETCH_HEAD; then
    git rebase --abort
    break
  fi
done
echo '::warning::推送自动标签失败，下次运行会重试'
