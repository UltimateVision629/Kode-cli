import { Box, Text } from 'ink'
import * as React from 'react'
import { z } from 'zod'
import { FallbackToolUseRejectedMessage } from '@components/FallbackToolUseRejectedMessage'
import { Tool } from '@tool'
import { getExperienceManager } from '@utils/experience'
import { DESCRIPTION, PROMPT } from './prompt'

const inputSchema = z.strictObject({
  task_description: z
    .string()
    .describe('当前任务的描述，用于提取相关经验'),
  max_experiences: z
    .number()
    .optional()
    .default(5)
    .describe('要提取的最大经验数量，默认为5条'),
  min_value: z
    .number()
    .optional()
    .default(5)
    .describe('经验的最小价值评分，默认为5（1-10分）'),
  categories: z
    .array(z.string())
    .optional()
    .describe('要筛选的经验分类，如果不指定则考虑所有分类'),
  tags: z
    .array(z.string())
    .optional()
    .describe('要筛选的经验标签，如果不指定则考虑所有标签'),
})

export const ExperienceExtractTool = {
  name: 'ExperienceExtract',
  async description() {
    return DESCRIPTION
  },
  async prompt() {
    return PROMPT
  },
  inputSchema,
  userFacingName() {
    return 'Extract Experiences'
  },
  async isEnabled() {
    return true
  },
  isReadOnly() {
    return true
  },
  isConcurrencySafe() {
    return true // 只读操作，支持并发执行
  },
  needsPermissions() {
    return false
  },
  renderResultForAssistant({ experiences }) {
    if (experiences.length === 0) {
      return '没有找到相关的经验。'
    }
    
    return `找到 ${experiences.length} 条相关经验：\n\n${experiences.map((exp, index) => 
      `${index + 1}. [${exp.category}] ${exp.content} (价值: ${exp.value}/10, 使用次数: ${exp.usageCount})`
    ).join('\n')}`
  },
  renderToolUseMessage(input) {
    const parts = []
    parts.push(`任务: "${input.task_description}"`)
    if (input.max_experiences) parts.push(`最大经验数: ${input.max_experiences}`)
    if (input.min_value) parts.push(`最小价值: ${input.min_value}`)
    if (input.categories?.length) parts.push(`分类: ${input.categories.join(', ')}`)
    if (input.tags?.length) parts.push(`标签: ${input.tags.join(', ')}`)
    
    return parts.join(', ')
  },
  renderToolUseRejectedMessage() {
    return <FallbackToolUseRejectedMessage />
  },
  renderToolResultMessage(output) {
    return (
      <Box justifyContent="space-between" overflowX="hidden" width="100%">
        <Box flexDirection="row">
          <Text>&nbsp;&nbsp;⎿ &nbsp;</Text>
          <Text>提取了 {output.experiences.length} 条相关经验</Text>
        </Box>
      </Box>
    )
  },
  async validateInput(input, context) {
    // 验证参数范围
    if (input.max_experiences && (input.max_experiences < 1 || input.max_experiences > 20)) {
      return { result: false, message: '最大经验数必须在1-20之间' }
    }
    
    if (input.min_value && (input.min_value < 1 || input.min_value > 10)) {
      return { result: false, message: '最小价值评分必须在1-10之间' }
    }
    
    return { result: true }
  },
  async *call({ task_description, max_experiences = 5, min_value = 5, categories, tags }, context) {
    const experienceManager = getExperienceManager(context?.agentId)
    const allExperiences = experienceManager.getAllExperiences()
    
    // 如果没有经验，直接返回空结果
    if (allExperiences.length === 0) {
      yield {
        type: 'result',
        data: {
          experiences: [],
          total_experiences: 0,
          filtered_experiences: 0,
          stats: experienceManager.getStats()
        },
        resultForAssistant: '经验数据库为空，没有找到相关经验。'
      }
      return
    }
    
    // 第一步：基础筛选（价值评分和分类/标签）
    let filteredExperiences = allExperiences.filter(exp => 
      exp.value >= min_value
    )
    
    if (categories && categories.length > 0) {
      filteredExperiences = filteredExperiences.filter(exp => 
        categories.includes(exp.category)
      )
    }
    
    if (tags && tags.length > 0) {
      filteredExperiences = filteredExperiences.filter(exp => 
        tags.some(tag => exp.tags.includes(tag))
      )
    }
    
    // 第二步：基于任务描述的相关性评分
    const scoredExperiences = filteredExperiences.map(exp => {
      let relevanceScore = 0
      
      // 1. 基于分类的相关性（如果任务描述包含分类关键词）
      const categoryKeywords = {
        'system_design': ['架构', '设计', '系统', '模块', '组件'],
        'code_quality': ['代码', '质量', '规范', '风格', '重构'],
        'performance': ['性能', '优化', '速度', '内存', 'CPU'],
        'debugging': ['调试', '错误', 'bug', '问题', '修复'],
        'user_behavior': ['用户', '行为', '偏好', '需求', '反馈'],
        'data_structure': ['数据', '结构', '模型', '存储', '数据库'],
        'security': ['安全', '权限', '认证', '授权', '漏洞'],
        'testing': ['测试', '单元测试', '集成测试', '自动化'],
        'deployment': ['部署', '发布', '环境', '配置', '运维'],
        'general': ['通用', '一般', '基础', '原则', '最佳实践']
      }
      
      // 检查分类关键词匹配
      if (categoryKeywords[exp.category]) {
        const matches = categoryKeywords[exp.category].filter(keyword => 
          task_description.toLowerCase().includes(keyword.toLowerCase())
        )
        relevanceScore += matches.length * 2
      }
      
      // 2. 基于标签的相关性
      const tagMatches = exp.tags.filter(tag => 
        task_description.toLowerCase().includes(tag.toLowerCase())
      )
      relevanceScore += tagMatches.length
      
      // 3. 基于内容关键词匹配
      const contentKeywords = exp.content.toLowerCase().split(/[ ,.，。]/).filter(word => 
        word.length > 2 && task_description.toLowerCase().includes(word)
      )
      relevanceScore += contentKeywords.length * 0.5
      
      // 4. 价值评分加成（高价值经验优先）
      relevanceScore += exp.value * 0.3
      
      // 5. 使用频率加成（常用经验优先）
      relevanceScore += Math.min(exp.usageCount * 0.1, 2) // 最多加2分
      
      return {
        ...exp,
        relevanceScore
      }
    })
    
    // 第三步：按相关性评分排序
    scoredExperiences.sort((a, b) => b.relevanceScore - a.relevanceScore)
    
    // 第四步：限制返回数量
    const topExperiences = scoredExperiences.slice(0, max_experiences)
    
    // 第五步：标记这些经验为已使用
    topExperiences.forEach(exp => {
      experienceManager.markExperienceUsed(exp.id)
    })
    
    // 准备输出数据
    const output = {
      experiences: topExperiences.map(exp => ({
        id: exp.id,
        content: exp.content,
        category: exp.category,
        value: exp.value,
        usageCount: exp.usageCount,
        tags: exp.tags,
        relevanceScore: Math.round(exp.relevanceScore * 10) / 10,
        lastUsedAt: exp.lastUsedAt
      })),
      total_experiences: allExperiences.length,
      filtered_experiences: filteredExperiences.length,
      stats: experienceManager.getStats()
    }
    
    yield {
      type: 'result',
      data: output,
      resultForAssistant: this.renderResultForAssistant(output),
    }
  },
} satisfies Tool<typeof inputSchema, {
  experiences: Array<{
    id: string
    content: string
    category: string
    value: number
    usageCount: number
    tags: string[]
    relevanceScore: number
    lastUsedAt?: string
  }>
  total_experiences: number
  filtered_experiences: number
  stats: any
}>