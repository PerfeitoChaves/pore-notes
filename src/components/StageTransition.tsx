import { Component, type ReactNode, type RefObject } from 'react';
import { captureLeavingPage, pageIdOf, playPageChange, type LeavingPage } from '../lib/motion/pages';
import { animateStageEntrance } from '../lib/motion/runtime';

interface StageTransitionProps {
  /** Changes when another page (or another view of the page) takes the stage. */
  stageKey: string;
  /** Set when the user moved through the history. Read once per change. */
  takeDirection: () => 'back' | 'forward' | null;
  /** The page now showing. */
  pageRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

/**
 * The place pages are shown in. It is a class because only a class component
 * is told about a change while the old page is still on screen
 * (getSnapshotBeforeUpdate): that is when its position and scroll can be read.
 */
export class StageTransition extends Component<StageTransitionProps, object, LeavingPage | null> {
  componentDidMount(): void {
    const page = this.props.pageRef.current;
    if (page) animateStageEntrance(page, 'launch');
  }

  getSnapshotBeforeUpdate(prev: StageTransitionProps): LeavingPage | null {
    const page = this.props.pageRef.current;
    return prev.stageKey !== this.props.stageKey && page ? captureLeavingPage(page) : null;
  }

  componentDidUpdate(prev: StageTransitionProps, _state: object, leaving: LeavingPage | null): void {
    const { stageKey, takeDirection, pageRef } = this.props;
    const entering = pageRef.current;
    if (prev.stageKey === stageKey || !entering) return;
    const direction = takeDirection();
    if (playPageChange({ from: prev.stageKey, to: stageKey, leaving, entering, direction })) return;
    const unlocked = prev.stageKey.startsWith('stage:locked');
    const samePage = pageIdOf(prev.stageKey) !== null && pageIdOf(prev.stageKey) === pageIdOf(stageKey);
    animateStageEntrance(entering, samePage && !unlocked ? 'swap' : 'screen');
  }

  render(): ReactNode {
    const { stageKey, pageRef, children } = this.props;
    return (
      <div ref={pageRef} key={stageKey} className="stage-motion-wrap">
        {children}
      </div>
    );
  }
}
