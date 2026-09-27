import { Component, ElementRef, inject, signal, ViewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Track } from '../../shared/models/track.model';
import { TrackService } from '../../shared/services/track.service';

@Component({
  imports: [ReactiveFormsModule],
  templateUrl: './tracks-page.html',
  styleUrl: './tracks-page.css',
})
export class TracksPageComponent {
  private readonly service = inject(TrackService);

  @ViewChild('audioInput') private audioInput?: ElementRef<HTMLInputElement>;

  readonly tracks = signal<Track[]>([]);
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly uploading = signal(false);
  readonly uploadError = signal('');
  readonly uploadSuccess = signal('');
  readonly audioUrl = signal('');
  readonly title = new FormControl('', { nonNullable: true });
  file?: File;

  private readonly maxFileSize = 25 * 1024 * 1024;
  private readonly allowedAudioTypes = new Set([
    'audio/mpeg',
    'audio/wav',
    'audio/x-wav',
    'audio/ogg',
    'audio/mp4',
    'audio/x-m4a',
  ]);

  constructor() {
    this.load();
  }

  choose(event: Event): void {
    this.file = (event.target as HTMLInputElement).files?.[0];
    this.uploadError.set('');
    this.uploadSuccess.set('');
    console.debug('[TracksPage] Fichier sélectionné', this.file?.name);
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.service.list(this.page(), 5).subscribe({
      next: (response) => {
        console.debug('[TracksPage] Pistes chargées', response.items.length);
        this.tracks.set(response.items);
        this.pages.set(response.pages);
        this.loading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        console.error('[TracksPage] Chargement impossible', error);
        this.error.set(error.error?.message || 'Unable to load your tracks.');
        this.loading.set(false);
      },
    });
  }

  go(targetPage: number): void {
    if (
      targetPage < 1 ||
      targetPage > this.pages() ||
      targetPage === this.page() ||
      this.loading()
    ) {
      return;
    }

    this.page.set(targetPage);
    this.load();
  }

  upload(): void {
    this.uploadError.set('');
    this.uploadSuccess.set('');

    if (this.uploading()) {
      return;
    }

    const file = this.file;
    if (!file) {
      this.uploadError.set('Veuillez sélectionner un fichier audio.');
      return;
    }

    if (file.size > this.maxFileSize) {
      this.uploadError.set('Le fichier doit faire au maximum 25 Mo.');
      return;
    }

    if (!this.allowedAudioTypes.has(file.type)) {
      this.uploadError.set('Ce format audio n’est pas accepté.');
      return;
    }

    this.uploading.set(true);
    this.service.upload(file, this.title.value || file.name).subscribe({
      next: (track) => {
        console.debug('[TracksPage] Piste envoyée', track.id);
        this.title.setValue('');
        this.file = undefined;
        if (this.audioInput) {
          this.audioInput.nativeElement.value = '';
        }
        this.uploadSuccess.set('Piste envoyée avec succès.');
        this.page.set(1);
        this.uploading.set(false);
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        console.error('[TracksPage] Envoi impossible', error);
        this.uploadError.set(
          error.error?.message || 'Impossible d’envoyer la piste.',
        );
        this.uploading.set(false);
      },
    });
  }

  play(track: Track): void {
    this.service.audio(track.id).subscribe({
      next: (blob) => {
        console.debug('[TracksPage] Audio chargé', track.id);
        const previousUrl = this.audioUrl();
        if (previousUrl) URL.revokeObjectURL(previousUrl);
        this.audioUrl.set(URL.createObjectURL(blob));
      },
      error: (error) => console.error('[TracksPage] Lecture impossible', error),
    });
  }
}
