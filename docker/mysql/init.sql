-- drône avoidance system · M0 schema
-- 字符集统一 utf8mb4

CREATE DATABASE IF NOT EXISTS drone_avoidance
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;

USE drone_avoidance;

-- 1. 用户
CREATE TABLE IF NOT EXISTS sys_user (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username      VARCHAR(64)  NOT NULL,
  password_hash VARCHAR(128) NOT NULL,
  role          VARCHAR(16)  NOT NULL DEFAULT 'user',
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2. 场景
CREATE TABLE IF NOT EXISTS scenario (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name           VARCHAR(64)  NOT NULL,
  width          INT          NOT NULL,
  height         INT          NOT NULL,
  resolution     DECIMAL(5,2) NOT NULL DEFAULT 1.00,
  terrain_params JSON         NOT NULL,
  seed           INT          NOT NULL,
  created_by     BIGINT UNSIGNED NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_scenario_creator (created_by)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 3. 静态障碍
CREATE TABLE IF NOT EXISTS obstacle (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  scenario_id   BIGINT UNSIGNED NOT NULL,
  type          ENUM('PEAK','TREE','BUILDING','TOWER') NOT NULL,
  geometry      JSON          NOT NULL,
  cx            DOUBLE        NOT NULL,
  cy            DOUBLE        NOT NULL,
  cz            DOUBLE        NOT NULL,
  safety_radius DOUBLE        NOT NULL DEFAULT 5.0,
  PRIMARY KEY (id),
  KEY idx_obstacle_scenario (scenario_id),
  CONSTRAINT fk_obstacle_scenario FOREIGN KEY (scenario_id)
    REFERENCES scenario (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 4. 算法参数
CREATE TABLE IF NOT EXISTS algo_config (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(64) NOT NULL,
  algo_type   ENUM('ASTAR','RRT_STAR','APF','DWA') NOT NULL,
  params      JSON        NOT NULL,
  is_default  TINYINT(1)  NOT NULL DEFAULT 0,
  created_at  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_algo_type (algo_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. 仿真任务
CREATE TABLE IF NOT EXISTS mission (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  scenario_id     BIGINT UNSIGNED NOT NULL,
  algo_config_id  BIGINT UNSIGNED NOT NULL,
  mode            ENUM('STATIC','DYNAMIC') NOT NULL DEFAULT 'STATIC',
  status          ENUM('PENDING','RUNNING','SUCCESS','FAILED','CANCELED') NOT NULL DEFAULT 'PENDING',
  seed            INT          NOT NULL DEFAULT 0,
  uav_params      JSON         NULL,
  started_at      DATETIME     NULL,
  finished_at     DATETIME     NULL,
  error_msg       TEXT         NULL,
  created_by      BIGINT UNSIGNED NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_mission_status (status),
  KEY idx_mission_scenario (scenario_id),
  KEY idx_mission_created (created_at),
  CONSTRAINT fk_mission_scenario FOREIGN KEY (scenario_id)
    REFERENCES scenario (id) ON DELETE CASCADE,
  CONSTRAINT fk_mission_algo FOREIGN KEY (algo_config_id)
    REFERENCES algo_config (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 6. 轨迹点
CREATE TABLE IF NOT EXISTS trajectory (
  mission_id  BIGINT UNSIGNED NOT NULL,
  seq         INT             NOT NULL,
  t           FLOAT           NOT NULL,
  x           FLOAT           NOT NULL,
  y           FLOAT           NOT NULL,
  z           FLOAT           NOT NULL,
  heading     FLOAT           NOT NULL DEFAULT 0,
  v           FLOAT           NOT NULL DEFAULT 0,
  risk_level  TINYINT         NOT NULL DEFAULT 0,
  PRIMARY KEY (mission_id, seq),
  CONSTRAINT fk_traj_mission FOREIGN KEY (mission_id)
    REFERENCES mission (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 7. 任务指标
CREATE TABLE IF NOT EXISTS mission_metric (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mission_id         BIGINT UNSIGNED NOT NULL,
  path_length        DOUBLE        NOT NULL DEFAULT 0,
  flight_time        DOUBLE        NOT NULL DEFAULT 0,
  energy             DOUBLE        NOT NULL DEFAULT 0,
  min_clearance      DOUBLE        NOT NULL DEFAULT 0,
  collision_count    INT           NOT NULL DEFAULT 0,
  success            TINYINT(1)    NOT NULL DEFAULT 0,
  smoothness_max_curv DOUBLE       NULL,
  heading_rate_max   DOUBLE        NULL,
  global_cost_ms     DOUBLE        NULL,
  local_cost_ms_avg  DOUBLE        NULL,
  local_cost_ms_p99  DOUBLE        NULL,
  replan_count       INT           NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uk_metric_mission (mission_id),
  CONSTRAINT fk_metric_mission FOREIGN KEY (mission_id)
    REFERENCES mission (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 8. 行为决策日志
CREATE TABLE IF NOT EXISTS behavior_log (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mission_id     BIGINT UNSIGNED NOT NULL,
  t              FLOAT           NOT NULL,
  from_behavior  VARCHAR(16)     NOT NULL,
  to_behavior    VARCHAR(16)     NOT NULL,
  trigger_reason VARCHAR(64)     NOT NULL,
  risk_level     TINYINT         NOT NULL DEFAULT 0,
  ttc            DOUBLE          NULL,
  clearance      DOUBLE          NULL,
  PRIMARY KEY (id),
  KEY idx_behavior_mission (mission_id),
  KEY idx_behavior_time (mission_id, t),
  CONSTRAINT fk_behavior_mission FOREIGN KEY (mission_id)
    REFERENCES mission (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 9. 动态障碍
CREATE TABLE IF NOT EXISTS dynamic_obstacle (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mission_id BIGINT UNSIGNED NOT NULL,
  type       VARCHAR(16)     NOT NULL DEFAULT 'BIRD',
  radius     DOUBLE          NOT NULL DEFAULT 0.3,
  spawn_t    DOUBLE          NOT NULL DEFAULT 0,
  spawn_x    DOUBLE          NOT NULL,
  spawn_y    DOUBLE          NOT NULL,
  spawn_z    DOUBLE          NOT NULL,
  vx         DOUBLE          NOT NULL DEFAULT 0,
  vy         DOUBLE          NOT NULL DEFAULT 0,
  vz         DOUBLE          NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_dyn_mission (mission_id),
  CONSTRAINT fk_dyn_mission FOREIGN KEY (mission_id)
    REFERENCES mission (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;