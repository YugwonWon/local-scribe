-- 화면에 "몇 분째 만드는 중"인지 보여 줄 때 쓴다. locked_at은 살아 있다는 표시라 계속 새로 적혀 시작 시각이 아니다.
ALTER TABLE job ADD COLUMN started_at timestamptz;
