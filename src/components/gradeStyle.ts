import { GradeId } from '../domain/types';

/**
 * 학년마다 쓰는 색. 탭·머리띠처럼 테마와 상관없이 그 학년 색을 보여야 하는 곳에 씁니다.
 * Tailwind 가 빌드할 때 글자 그대로 찾으므로 클래스 이름을 통째로 적어 둡니다.
 */
export const GRADE_STYLE: Record<GradeId, { active: string; dot: string; label: string }> = {
  '1': { active: 'bg-[#15643a]', dot: 'bg-green-300', label: '초록색' },
  '2': { active: 'bg-[#005691]', dot: 'bg-blue-300', label: '파란색' },
  '3': { active: 'bg-[#9b1c1c]', dot: 'bg-red-300', label: '붉은색' },
};
