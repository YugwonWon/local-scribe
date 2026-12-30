-- 단락별 요약만으로는 회의 전체가 한눈에 들어오지 않아 세 가지를 더 담는다.
--   overview       회의 전체를 한 단락으로 적은 글
--   speaker_points 발언자별 의견 [{diar_label, points[]}]. 이름이나 speaker_id가 아니라 이 녹음 속 목소리
--                  (diar_label)로 가리킨다 — 요약을 만든 뒤 이름을 붙이거나 다른 사람으로 바꿔도 따라간다.
--   open_issues    결론이 나지 않은 쟁점
ALTER TABLE meeting_summary
  ADD COLUMN overview text NOT NULL DEFAULT '',
  ADD COLUMN speaker_points jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN open_issues jsonb NOT NULL DEFAULT '[]'::jsonb;
