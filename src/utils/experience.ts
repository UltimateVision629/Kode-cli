import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs'
import { join } from 'path'
import { MEMORY_DIR } from './env'
import { resolveAgentId } from './agentStorage'

/**
 * 经验条目接口
 */
export interface ExperienceEntry {
  id: string
  content: string
  category: string
  value: number // 1-10 的价值评分
  createdAt: string
  lastUsedAt?: string
  usageCount: number
  tags: string[]
  source?: string // 来源，如 "session_memory", "task_completion" 等
}

/**
 * 经验数据库接口
 */
export interface ExperienceDatabase {
  version: string
  agentId: string
  experiences: ExperienceEntry[]
  createdAt: string
  updatedAt: string
  stats: {
    totalExperiences: number
    averageValue: number
    mostUsedCategory: string
    lastUpdated: string
  }
}

/**
 * 经验提取结果接口
 */
export interface ExperienceExtractionResult {
  content: string
  category: string
  value: number
  tags: string[]
}

/**
 * 经验管理器类
 */
export class ExperienceManager {
  private agentId: string
  private experienceDir: string
  private experienceFilePath: string

  constructor(agentId?: string) {
    this.agentId = resolveAgentId(agentId)
    this.experienceDir = join(MEMORY_DIR, 'agents', this.agentId, 'experiences')
    this.experienceFilePath = join(this.experienceDir, 'experience_db.json')
    
    // 确保目录存在
    this.ensureDirectoryExists()
  }

  /**
   * 确保经验目录存在
   */
  private ensureDirectoryExists(): void {
    if (!existsSync(this.experienceDir)) {
      mkdirSync(this.experienceDir, { recursive: true })
    }
  }

  /**
   * 加载经验数据库
   */
  private loadDatabase(): ExperienceDatabase {
    if (!existsSync(this.experienceFilePath)) {
      return this.createNewDatabase()
    }

    try {
      const content = readFileSync(this.experienceFilePath, 'utf-8')
      const db = JSON.parse(content) as ExperienceDatabase
      
      // 验证数据库结构
      if (!db.version || !db.experiences || !Array.isArray(db.experiences)) {
        return this.createNewDatabase()
      }
      
      return db
    } catch (error) {
      console.error('Failed to load experience database:', error)
      return this.createNewDatabase()
    }
  }

  /**
   * 创建新的经验数据库
   */
  private createNewDatabase(): ExperienceDatabase {
    const now = new Date().toISOString()
    return {
      version: '1.0.0',
      agentId: this.agentId,
      experiences: [],
      createdAt: now,
      updatedAt: now,
      stats: {
        totalExperiences: 0,
        averageValue: 0,
        mostUsedCategory: 'general',
        lastUpdated: now
      }
    }
  }

  /**
   * 保存经验数据库
   */
  private saveDatabase(db: ExperienceDatabase): void {
    const now = new Date().toISOString()
    db.updatedAt = now
    db.stats.lastUpdated = now
    db.stats.totalExperiences = db.experiences.length
    db.stats.averageValue = this.calculateAverageValue(db.experiences)
    db.stats.mostUsedCategory = this.getMostUsedCategory(db.experiences)

    try {
      writeFileSync(this.experienceFilePath, JSON.stringify(db, null, 2), 'utf-8')
    } catch (error) {
      console.error('Failed to save experience database:', error)
      throw error
    }
  }

  /**
   * 计算平均价值
   */
  private calculateAverageValue(experiences: ExperienceEntry[]): number {
    if (experiences.length === 0) return 0
    const total = experiences.reduce((sum, exp) => sum + exp.value, 0)
    return Math.round((total / experiences.length) * 10) / 10
  }

  /**
   * 获取最常用的分类
   */
  private getMostUsedCategory(experiences: ExperienceEntry[]): string {
    if (experiences.length === 0) return 'general'
    
    const categoryCounts: Record<string, number> = {}
    experiences.forEach(exp => {
      categoryCounts[exp.category] = (categoryCounts[exp.category] || 0) + 1
    })
    
    return Object.entries(categoryCounts).sort((a, b) => b[1] - a[1])[0][0]
  }

  /**
   * 生成经验ID
   */
  private generateExperienceId(): string {
    return `exp_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  }

  /**
   * 添加新经验
   */
  addExperience(content: string, category: string = 'general', value: number = 5, tags: string[] = [], source?: string): ExperienceEntry {
    const db = this.loadDatabase()
    const now = new Date().toISOString()
    
    const newExperience: ExperienceEntry = {
      id: this.generateExperienceId(),
      content,
      category,
      value: Math.max(1, Math.min(10, value)), // 限制在1-10之间
      createdAt: now,
      lastUsedAt: now,
      usageCount: 0,
      tags,
      source
    }
    
    db.experiences.push(newExperience)
    
    // 如果经验超过100条，清理低价值经验
    if (db.experiences.length > 100) {
      this.cleanupLowValueExperiences(db)
    }
    
    this.saveDatabase(db)
    return newExperience
  }

  /**
   * 批量添加经验
   */
  addExperiences(experiences: Array<{
    content: string
    category?: string
    value?: number
    tags?: string[]
    source?: string
  }>): ExperienceEntry[] {
    const db = this.loadDatabase()
    const now = new Date().toISOString()
    const newExperiences: ExperienceEntry[] = []
    
    experiences.forEach(exp => {
      const newExperience: ExperienceEntry = {
        id: this.generateExperienceId(),
        content: exp.content,
        category: exp.category || 'general',
        value: Math.max(1, Math.min(10, exp.value || 5)),
        createdAt: now,
        lastUsedAt: now,
        usageCount: 0,
        tags: exp.tags || [],
        source: exp.source
      }
      
      db.experiences.push(newExperience)
      newExperiences.push(newExperience)
    })
    
    // 如果经验超过100条，清理低价值经验
    if (db.experiences.length > 100) {
      this.cleanupLowValueExperiences(db)
    }
    
    this.saveDatabase(db)
    return newExperiences
  }

  /**
   * 重新评估经验价值
   * 基于使用频率、时间衰减和内容质量等因素
   */
  private reevaluateExperienceValue(experience: ExperienceEntry): number {
    const now = new Date()
    const createdAt = new Date(experience.createdAt)
    const lastUsedAt = experience.lastUsedAt ? new Date(experience.lastUsedAt) : createdAt
    
    // 基础价值
    let value = experience.value
    
    // 1. 使用频率加成（最多+2分）
    const usageBonus = Math.min(experience.usageCount * 0.1, 2)
    value += usageBonus
    
    // 2. 时间衰减（创建时间越久，价值衰减）
    const daysSinceCreation = (now.getTime() - createdAt.getTime()) / (1000 * 60 * 60 * 24)
    const timeDecay = Math.min(daysSinceCreation * 0.01, 1) // 每天衰减0.01分，最多衰减1分
    value -= timeDecay
    
    // 3. 最近使用加成（最近使用过的经验更有价值）
    const daysSinceLastUse = (now.getTime() - lastUsedAt.getTime()) / (1000 * 60 * 60 * 24)
    const recencyBonus = daysSinceLastUse < 7 ? 0.5 : 0 // 一周内使用过，加0.5分
    
    // 4. 内容质量评估（基于内容长度和标签数量）
    const contentLength = experience.content.length
    const lengthBonus = Math.min(contentLength / 100, 1) // 每100字符加0.1分，最多加1分
    const tagsBonus = Math.min(experience.tags.length * 0.2, 1) // 每个标签加0.2分，最多加1分
    
    value += recencyBonus + lengthBonus + tagsBonus
    
    // 确保价值在1-10之间
    return Math.max(1, Math.min(10, Math.round(value * 10) / 10))
  }
  
  /**
   * 计算经验之间的相似度
   * 基于内容、分类、标签的相似性
   */
  private calculateSimilarity(exp1: ExperienceEntry, exp2: ExperienceEntry): number {
    let similarity = 0
    const maxScore = 10
    
    // 1. 分类相似度（权重：3分）
    if (exp1.category === exp2.category) {
      similarity += 3
    }
    
    // 2. 标签相似度（权重：4分）
    const commonTags = exp1.tags.filter(tag => exp2.tags.includes(tag))
    const tagSimilarity = (commonTags.length / Math.max(exp1.tags.length, exp2.tags.length, 1)) * 4
    similarity += tagSimilarity
    
    // 3. 内容相似度（权重：3分）
    // 简单的基于关键词的相似度计算
    const words1 = exp1.content.toLowerCase().split(/\s+/)
    const words2 = exp2.content.toLowerCase().split(/\s+/)
    const commonWords = words1.filter(word => 
      word.length > 3 && words2.includes(word)
    )
    const contentSimilarity = (commonWords.length / Math.max(words1.length, words2.length, 1)) * 3
    similarity += contentSimilarity
    
    return Math.min(similarity, maxScore)
  }
  
  /**
   * 将经验分组为相似组
   */
  private groupSimilarExperiences(experiences: ExperienceEntry[], similarityThreshold: number = 6): ExperienceEntry[][] {
    const groups: ExperienceEntry[][] = []
    const visited = new Set<string>()
    
    for (let i = 0; i < experiences.length; i++) {
      const exp1 = experiences[i]
      if (visited.has(exp1.id)) continue
      
      const group: ExperienceEntry[] = [exp1]
      visited.add(exp1.id)
      
      for (let j = i + 1; j < experiences.length; j++) {
        const exp2 = experiences[j]
        if (visited.has(exp2.id)) continue
        
        const similarity = this.calculateSimilarity(exp1, exp2)
        if (similarity >= similarityThreshold) {
          group.push(exp2)
          visited.add(exp2.id)
        }
      }
      
      if (group.length > 1) {
        groups.push(group)
      }
    }
    
    return groups
  }
  
  /**
   * 从相似组中选择最佳经验
   */
  private selectBestExperienceFromGroup(group: ExperienceEntry[]): ExperienceEntry {
    // 按综合评分排序：价值 * 0.5 + 使用次数 * 0.3 + 内容长度 * 0.2
    return group.sort((a, b) => {
      const scoreA = (a.value * 0.5) + (a.usageCount * 0.3) + (a.content.length * 0.0002)
      const scoreB = (b.value * 0.5) + (b.usageCount * 0.3) + (b.content.length * 0.0002)
      return scoreB - scoreA // 降序排序
    })[0]
  }
  
  /**
   * 清理低价值经验（超过100条时删除30%）
   * 新逻辑：重新评估价值，合并相似经验
   */
  private cleanupLowValueExperiences(db: ExperienceDatabase): void {
    const totalExperiences = db.experiences.length
    if (totalExperiences <= 100) return
    
    const experiencesToRemove = Math.ceil(totalExperiences * 0.3) // 删除30%
    
    // 1. 重新评估所有经验的价值
    db.experiences.forEach(exp => {
      exp.value = this.reevaluateExperienceValue(exp)
    })
    
    // 2. 按重新评估后的价值排序
    db.experiences.sort((a, b) => {
      // 首先按重新评估后的价值排序
      if (a.value !== b.value) return a.value - b.value
      
      // 然后按使用次数排序（使用次数少的优先删除）
      if (a.usageCount !== b.usageCount) return a.usageCount - b.usageCount
      
      // 最后按创建时间排序（旧的优先删除）
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    })
    
    // 3. 识别相似经验组
    const lowValueExperiences = db.experiences.slice(0, Math.min(experiencesToRemove * 2, db.experiences.length))
    const similarGroups = this.groupSimilarExperiences(lowValueExperiences, 6)
    
    // 4. 在相似组中只保留最佳经验
    const experiencesToKeepFromGroups = new Set<string>()
    similarGroups.forEach(group => {
      const bestExp = this.selectBestExperienceFromGroup(group)
      experiencesToKeepFromGroups.add(bestExp.id)
    })
    
    // 5. 构建要删除的经验列表
    const experiencesToDelete: string[] = []
    let deletedCount = 0
    
    for (const exp of db.experiences) {
      if (deletedCount >= experiencesToRemove) break
      
      // 如果是相似组中的最佳经验，跳过
      if (experiencesToKeepFromGroups.has(exp.id)) continue
      
      experiencesToDelete.push(exp.id)
      deletedCount++
    }
    
    // 6. 删除选中的经验
    db.experiences = db.experiences.filter(exp => !experiencesToDelete.includes(exp.id))
    
    console.log(`清理完成：删除了 ${deletedCount} 条经验，保留了 ${experiencesToKeepFromGroups.size} 条相似组中的最佳经验`)
  }

  /**
   * 获取所有经验
   */
  getAllExperiences(): ExperienceEntry[] {
    const db = this.loadDatabase()
    return [...db.experiences].sort((a, b) => b.value - a.value) // 按价值降序排序
  }

  /**
   * 获取按分类筛选的经验
   */
  getExperiencesByCategory(category: string): ExperienceEntry[] {
    const db = this.loadDatabase()
    return db.experiences
      .filter(exp => exp.category === category)
      .sort((a, b) => b.value - a.value)
  }

  /**
   * 获取按标签筛选的经验
   */
  getExperiencesByTag(tag: string): ExperienceEntry[] {
    const db = this.loadDatabase()
    return db.experiences
      .filter(exp => exp.tags.includes(tag))
      .sort((a, b) => b.value - a.value)
  }

  /**
   * 获取高价值经验（价值>=7）
   */
  getHighValueExperiences(): ExperienceEntry[] {
    const db = this.loadDatabase()
    return db.experiences
      .filter(exp => exp.value >= 7)
      .sort((a, b) => b.value - a.value)
  }

  /**
   * 更新经验使用情况
   */
  markExperienceUsed(experienceId: string): void {
    const db = this.loadDatabase()
    const experience = db.experiences.find(exp => exp.id === experienceId)
    
    if (experience) {
      experience.lastUsedAt = new Date().toISOString()
      experience.usageCount = (experience.usageCount || 0) + 1
      this.saveDatabase(db)
    }
  }

  /**
   * 更新经验价值评分
   */
  updateExperienceValue(experienceId: string, newValue: number): void {
    const db = this.loadDatabase()
    const experience = db.experiences.find(exp => exp.id === experienceId)
    
    if (experience) {
      experience.value = Math.max(1, Math.min(10, newValue))
      this.saveDatabase(db)
    }
  }

  /**
   * 删除经验
   */
  deleteExperience(experienceId: string): boolean {
    const db = this.loadDatabase()
    const initialLength = db.experiences.length
    db.experiences = db.experiences.filter(exp => exp.id !== experienceId)
    
    if (db.experiences.length < initialLength) {
      this.saveDatabase(db)
      return true
    }
    
    return false
  }
  
  /**
   * 手动重新评估所有经验的价值
   */
  reevaluateAllExperiences(): void {
    const db = this.loadDatabase()
    
    db.experiences.forEach(exp => {
      exp.value = this.reevaluateExperienceValue(exp)
    })
    
    this.saveDatabase(db)
    console.log(`重新评估完成：共评估了 ${db.experiences.length} 条经验`)
  }
  
  /**
   * 分析经验相似度并返回分组结果
   */
  analyzeSimilarExperiences(similarityThreshold: number = 6): Array<{
    groupId: string
    experiences: ExperienceEntry[]
    bestExperience: ExperienceEntry
    similarityScore: number
  }> {
    const db = this.loadDatabase()
    const groups = this.groupSimilarExperiences(db.experiences, similarityThreshold)
    
    return groups.map((group, index) => {
      const bestExp = this.selectBestExperienceFromGroup(group)
      
      // 计算组的平均相似度
      let totalSimilarity = 0
      let pairCount = 0
      
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          totalSimilarity += this.calculateSimilarity(group[i], group[j])
          pairCount++
        }
      }
      
      const avgSimilarity = pairCount > 0 ? totalSimilarity / pairCount : 0
      
      return {
        groupId: `group_${index + 1}`,
        experiences: group,
        bestExperience: bestExp,
        similarityScore: Math.round(avgSimilarity * 10) / 10
      }
    })
  }
  
  /**
   * 合并相似经验（手动触发）
   * 返回合并结果统计
   */
  mergeSimilarExperiences(similarityThreshold: number = 6): {
    totalGroups: number
    mergedCount: number
    keptCount: number
    groups: Array<{
      groupId: string
      originalCount: number
      keptExperience: ExperienceEntry
    }>
  } {
    const db = this.loadDatabase()
    const groups = this.groupSimilarExperiences(db.experiences, similarityThreshold)
    
    const experiencesToDelete = new Set<string>()
    const keptExperiences: ExperienceEntry[] = []
    
    groups.forEach((group, index) => {
      const bestExp = this.selectBestExperienceFromGroup(group)
      keptExperiences.push(bestExp)
      
      // 标记要删除的经验（除了最佳经验）
      group.forEach(exp => {
        if (exp.id !== bestExp.id) {
          experiencesToDelete.add(exp.id)
        }
      })
    })
    
    // 删除相似经验（保留最佳经验）
    const originalCount = db.experiences.length
    db.experiences = db.experiences.filter(exp => !experiencesToDelete.has(exp.id))
    const mergedCount = originalCount - db.experiences.length
    
    this.saveDatabase(db)
    
    return {
      totalGroups: groups.length,
      mergedCount,
      keptCount: keptExperiences.length,
      groups: groups.map((group, index) => ({
        groupId: `group_${index + 1}`,
        originalCount: group.length,
        keptExperience: this.selectBestExperienceFromGroup(group)
      }))
    }
  }

  /**
   * 获取数据库统计信息
   */
  getStats(): ExperienceDatabase['stats'] {
    const db = this.loadDatabase()
    return { ...db.stats }
  }

  /**
   * 从会话记忆中提取经验
   * 使用大模型分析会话内容，提取有价值的经验
   */
  async extractExperiencesFromSession(memoryContent: string): Promise<ExperienceExtractionResult[]> {
    try {
      // 如果会话内容太短，不生成经验
      if (memoryContent.length < 100) {
        console.log('会话内容过短，跳过经验生成')
        return []
      }
      
      // 使用大模型分析会话内容
      const analyzedExperiences = await this.analyzeSessionWithAI(memoryContent)
      
      // 只返回AI分析的经验，不添加默认经验
      return analyzedExperiences
      
    } catch (error) {
      console.error('AI分析会话失败，跳过经验生成:', error)
      return []
    }
  }
  
  /**
   * 使用大模型分析会话内容
   */
  private async analyzeSessionWithAI(memoryContent: string): Promise<ExperienceExtractionResult[]> {
    try {
      // 动态导入AI服务，避免循环依赖
      const { getGlobalConfig } = await import('./config')
      const { ModelManager } = await import('./model')
      const { getCompletionWithProfile } = await import('@services/openai')
      
      // 获取全局配置并创建ModelManager
      const config = await getGlobalConfig()
      const modelManager = new ModelManager(config)
      
      // 获取当前模型
      const currentModelName = modelManager.getCurrentModel()
      if (!currentModelName) {
        console.log('未配置AI模型，跳过AI分析')
        return []
      }
      
      // 获取模型配置
      const modelProfile = modelManager.findModelProfile(currentModelName)
      if (!modelProfile) {
        console.log(`找不到模型配置: ${currentModelName}，跳过AI分析`)
        return []
      }
      
      // 构建分析提示
      const prompt = this.buildAnalysisPrompt(memoryContent)
      
      // 调用AI模型分析
      console.log('正在使用AI模型分析会话内容...')
      const completion = await getCompletionWithProfile(
        modelProfile,
        {
          model: modelProfile.modelName,
          messages: [
            {
              role: 'user',
              content: prompt
            }
          ],
          max_tokens: 1000,
          temperature: 0.3,
          stream: false
        }
      )
      
      // 解析AI响应
      if (completion && typeof completion === 'object' && 'choices' in completion) {
        const content = completion.choices[0]?.message?.content || ''
        return this.parseAIResponse(content)
      }
      
      return []
      
    } catch (error) {
      console.error('AI分析失败:', error)
      return []
    }
  }
  
  /**
   * 构建分析提示
   */
  private buildAnalysisPrompt(memoryContent: string): string {
    const now = new Date().toISOString()
    const dateStr = now.split('T')[0]
    
    return `请分析以下会话内容，提取有价值的技术经验或学习点。每条经验应包含对话过程中的重要事实。请返回3-5条经验，每条经验包含：
1. content: 经验内容描述（具体、可操作），应包含对话过程中的重要事实
2. category: 分类（可选：system_design, code_quality, user_behavior, performance, security, data_structure, debugging, testing, documentation）
3. value: 价值评分（1-10分，10分最高）
4. tags: 相关标签数组（2-4个关键词）

会话内容：
${memoryContent.substring(0, 3000)}${memoryContent.length > 3000 ? '...（内容过长已截断）' : ''}

请以JSON数组格式返回，例如：
[
  {
    "content": "具体经验描述，包含对话过程中的重要事实",
    "category": "system_design",
    "value": 8,
    "tags": ["标签1", "标签2", "标签3"]
  }
]

注意：经验应该具体、可操作，避免泛泛而谈。每条经验都应包含从对话中提取的重要事实。`
  }

  /**
   * 解析AI响应
   */
  private parseAIResponse(aiResponse: string): ExperienceExtractionResult[] {
    try {
      // 尝试从响应中提取JSON
      const jsonMatch = aiResponse.match(/\[[\s\S]*\]/)
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0])
        if (Array.isArray(parsed)) {
          // 验证和规范化经验数据
          return parsed.map(exp => ({
            content: exp.content || '未提供内容',
            category: exp.category || 'general',
            value: Math.max(1, Math.min(10, exp.value || 5)),
            tags: Array.isArray(exp.tags) ? exp.tags : []
          })).filter(exp => exp.content.length > 10) // 过滤掉太短的内容
        }
      }
      
      // 如果无法解析JSON，返回空数组
      console.log('无法解析AI响应为JSON格式')
      return []
      
    } catch (error) {
      console.error('解析AI响应失败:', error)
      return []
    }
  }
  
  /**
   * 获取默认经验（备用）
   */
  private getDefaultExperiences(): ExperienceExtractionResult[] {
    // 不再添加默认经验，只返回空数组
    return []
  }

  /**
   * 公共经验提取和保存函数
   * 供 /exit 和 /compact 命令共享使用
   */
  async extractAndSaveExperiencesFromMemory(memoryContent: string, context: string = 'session_exit'): Promise<void> {
    try {
      console.log(`正在从${context === 'session_exit' ? '会话退出' : '内存压缩'}中提取经验...`)
      
      // 从会话记忆中提取经验（异步调用大模型）
      const extractedExperiences = await this.extractExperiencesFromSession(memoryContent)
      
      // 添加基于上下文的通用经验
      const contextExperiences = this.getContextSpecificExperiences(context)
      
      // 合并所有经验
      const allExperiences = [...extractedExperiences, ...contextExperiences]
      
      // 保存经验到数据库
      if (allExperiences.length > 0) {
        this.addExperiences(allExperiences)
        console.log(`✅ 已添加 ${allExperiences.length} 条经验`)
        
        // 显示统计信息
        const stats = this.getStats()
        console.log(`📊 经验数据库: ${stats.totalExperiences} 条经验, 平均价值: ${stats.averageValue}`)
        
        // 显示新增的经验摘要
        console.log('\n新增经验摘要:')
        extractedExperiences.forEach((exp, index) => {
          console.log(`${index + 1}. ${exp.content.substring(0, 60)}${exp.content.length > 60 ? '...' : ''}`)
        })
      } else {
        console.log('⚠️ 未提取到有价值的经验')
      }
    } catch (error) {
      console.error(`从${context}提取和保存经验失败:`, error)
    }
  }

  /**
   * 获取上下文特定的经验
   */
  private getContextSpecificExperiences(context: string): ExperienceExtractionResult[] {
    // 不再添加通用经验，只返回空数组
    return []
  }
}

/**
 * 全局经验管理器实例
 */
let globalExperienceManager: ExperienceManager | null = null

/**
 * 获取全局经验管理器实例
 */
export function getExperienceManager(agentId?: string): ExperienceManager {
  if (!globalExperienceManager) {
    globalExperienceManager = new ExperienceManager(agentId)
  }
  return globalExperienceManager
}

/**
 * 公共经验提取和保存函数（供外部调用）
 */
export async function extractAndSaveExperiences(memoryContent: string, agentId?: string, context: string = 'session_exit'): Promise<void> {
  const experienceManager = getExperienceManager(agentId)
  await experienceManager.extractAndSaveExperiencesFromMemory(memoryContent, context)
}