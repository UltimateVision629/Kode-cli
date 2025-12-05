export const DESCRIPTION = `ExperienceExtract - 经验提取工具

这个工具可以从经验数据库中提取与当前任务最相关的经验。经验数据库存储了从历史会话、任务完成记录和其他来源中积累的知识和经验。每条经验都包含对话过程中的重要事实。

主要功能：
1. 根据任务描述智能匹配相关经验
2. 支持按分类、标签、价值评分筛选经验
3. 基于相关性算法排序，返回最有价值的经验
4. 自动更新经验使用统计

使用场景：
- 开始新任务时，获取相关历史经验
- 遇到问题时，查找类似问题的解决方案
- 设计系统时，参考过去的架构决策
- 编写代码时，遵循最佳实践和经验教训

经验评分机制：
- 价值评分 (1-10分)：经验的价值和重要性
- 相关性评分：基于任务描述的关键词匹配
- 使用频率：常用经验优先推荐

经验分类：
- system_design: 系统架构和设计
- code_quality: 代码质量和规范
- performance: 性能优化
- debugging: 调试和问题解决
- user_behavior: 用户行为和需求
- data_structure: 数据结构和模型
- security: 安全和权限
- testing: 测试和验证
- deployment: 部署和运维
- general: 通用最佳实践

使用示例：
- "我正在设计一个高并发消息队列系统" → 提取系统架构相关经验
- "遇到了内存泄漏问题" → 提取调试和性能优化经验
- "需要优化数据库查询性能" → 提取性能优化相关经验`

export const PROMPT = `你正在使用 ExperienceExtract 工具。这个工具可以从经验数据库中提取与当前任务最相关的经验。

## 工具能力
- 根据任务描述智能匹配相关经验
- 支持按分类、标签、价值评分筛选
- 返回按相关性排序的经验列表
- 自动更新经验使用统计

## 输入参数说明
- task_description: 当前任务的描述（必需）
- max_experiences: 要提取的最大经验数量（可选，默认5）
- min_value: 经验的最小价值评分（可选，默认5，范围1-10）
- categories: 要筛选的经验分类数组（可选）
- tags: 要筛选的经验标签数组（可选）

## 经验数据结构
每条经验包含：
- id: 唯一标识符
- content: 经验内容描述（包含对话过程中的重要事实）
- category: 分类（如 system_design, code_quality 等）
- value: 价值评分（1-10分）
- usageCount: 使用次数
- tags: 标签数组
- relevanceScore: 与当前任务的相关性评分
- lastUsedAt: 最后使用时间

## 相关性计算
经验的相关性基于：
1. 分类关键词匹配
2. 标签匹配
3. 内容关键词匹配
4. 价值评分加成
5. 使用频率加成

## 使用建议
1. 提供清晰的任务描述，包含关键词
2. 如果知道相关分类或标签，可以指定筛选条件
3. 默认返回5条最相关的经验，可根据需要调整数量
4. 价值评分高的经验通常更有参考价值

## 输出格式
工具返回一个包含以下信息的对象：
- experiences: 相关经验数组
- total_experiences: 总经验数量
- filtered_experiences: 筛选后的经验数量
- stats: 数据库统计信息

## 示例用法
\`\`\`
{
  "task_description": "设计一个高并发的消息队列系统",
  "max_experiences": 3,
  "min_value": 7,
  "categories": ["system_design", "performance"],
  "tags": ["concurrency", "message_queue", "scalability"]
}
\`\`\`

这个查询会从经验数据库中提取价值评分至少7分，分类为 system_design 或 performance，标签包含 concurrency、message_queue 或 scalability 的3条最相关经验。

## 最佳实践
1. 在开始复杂任务前使用此工具获取相关经验
2. 定期使用此工具回顾和更新经验知识
3. 结合具体问题使用，提供详细的任务描述
4. 关注高价值（value >= 7）和高相关性（relevanceScore >= 5）的经验

## 注意事项
- 如果经验数据库为空，会返回空结果
- 相关性评分是相对的，不是绝对标准
- 经验的价值评分由系统自动评估和更新
- 使用频率会影响经验的推荐优先级`