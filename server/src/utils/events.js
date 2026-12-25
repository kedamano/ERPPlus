/**
 * 领域事件总线 —— 业务事件的统一发布/订阅点
 *
 * 设计目标：
 *  - 解耦：写操作只发事件，不直接调用通知/缓存失效/Webhook 等副作用
 *  - 可扩展：Webhook、审计、缓存、未来微服务拆分都作为订阅者接入
 *  - 安全：订阅者抛错不影响主业务事务（异步捕获并记日志）
 *
 * 事件命名约定：`<module>.<entity>.<action>`，如 finance.invoice.paid。
 * payload 约定：{ type, occurredAt, actorId, data }。
 *
 * 注意：事件在业务事务提交之后发布（调用方负责顺序），
 *       避免订阅者读到未提交或已回滚的数据。
 */
const { EventEmitter } = require('events');

const emitter = new EventEmitter();
// 订阅者数量会随 Webhook/缓存/通知增长，放宽默认上限并显式管理
emitter.setMaxListeners(50);

/** 已登记的事件类型（文档与 Webhook 订阅界面共用） */
const EVENT_TYPES = [
  'inventory.purchase_order.received',
  'sales.order.created',
  'sales.order.shipped',
  'finance.invoice.created',
  'finance.invoice.paid',
  'finance.voucher.created',
  'crm.service_request.status_changed',
  'crm.customer.created',
  'hr.employee.created',
  'projects.task.status_changed',
  'ai.action.created',
  'ai.action.executed',
  'ai.action.rejected',
  'insights.alert',
  'insights.digest',
  'ocr.extracted',
];

/**
 * 发布领域事件。
 * @param {string} type 事件类型
 * @param {object} data 业务数据
 * @param {object} [meta]
 * @param {string} [meta.actorId] 操作人 ID
 */
function publish(type, data = {}, meta = {}) {
  const event = {
    type,
    occurredAt: new Date().toISOString(),
    actorId: meta.actorId || null,
    data,
  };
  // 异步派发：逐个调用订阅者并独立捕获异常，
  // 单个订阅者抛错不影响其余订阅者与发布方
  setImmediate(() => {
    const channels = type === '*' ? ['*'] : [type, '*'];
    for (const channel of channels) {
      for (const handler of emitter.listeners(channel)) {
        try {
          handler(event);
        } catch (e) {
           
          console.error(`[events] subscriber error for ${channel}:`, e.message);
        }
      }
    }
  });
  return event;
}

/**
 * 订阅事件。
 * @param {string} type 事件类型或 '*' 通配
 * @param {(event: object) => void} handler
 * @returns {() => void} 取消订阅函数
 */
function subscribe(type, handler) {
  emitter.on(type, handler);
  return () => emitter.off(type, handler);
}

/** 测试辅助：清空全部订阅者 */
function clearSubscribers() {
  emitter.removeAllListeners();
}

module.exports = { publish, subscribe, clearSubscribers, EVENT_TYPES, emitter };
